import type { ExtractedDocument } from '../schemas/extracted.ts';
import { resolveMatchConfig, type MatchConfig } from './config.ts';
import { findDuplicates, splitReceipts, byDate } from './duplicates.ts';
import { duplicateInvoice, lineExceptions, missingDocument } from './exceptions.ts';
import { textSimilarityMatcher } from './fuzzy.ts';
import { groupByPo, type DocGroup } from './group.ts';
import { linkLines, pairWith, type Sides } from './pair.ts';
import type { FuzzyMatcher, MatchException, MatchGroup, MatchResult } from './types.ts';

export * from './config.ts';
export * from './types.ts';
export { descriptionSimilarity, textSimilarityMatcher, tokenize } from './fuzzy.ts';
export { normalizeSku, normalizePo, normalizeVendor } from './normalize.ts';
export { withinOneEdit } from './group.ts';
export { usd } from './exceptions.ts';

const NO_SIDES: Sides = new Map();
const ref = ({ doc, line }: { doc: ExtractedDocument; line: { lineNo: number } }) => ({
  docId: doc.id,
  lineNo: line.lineNo,
});

/**
 * Group documents by PO, detect duplicates, pair lines, and raise FR-09 exceptions with
 * explanations (M2). Deliveries and invoices of one order are added up per item (ADR-0017).
 * Pure and deterministic: no I/O (AC-8).
 *
 * `only` limits the work to some orders. The other documents are still used to recognize
 * duplicates, but their lines aren't paired, so they cost no AI calls.
 */
export async function matchDocuments(
  docs: readonly ExtractedDocument[],
  opts: {
    config?: Partial<MatchConfig>;
    fuzzy?: FuzzyMatcher;
    only?: (group: DocGroup) => boolean;
  } = {},
): Promise<MatchResult> {
  const cfg = resolveMatchConfig(opts.config);
  const fuzzy = opts.fuzzy ?? textSimilarityMatcher;
  const { groups, unassigned } = groupByPo(docs);
  const wanted = new Set(opts.only ? groups.filter(opts.only) : groups);

  const orders = groups.map((g) => ({
    group: g,
    po: g.docs.find((d) => d.type === 'PO'),
    ...splitReceipts(g.docs.filter((d) => d.type === 'RR')),
  }));
  const orderOf = new Map(orders.flatMap((o) => o.group.docs.map((d) => [d.id, o] as const)));

  // Each document is paired with its order at most once.
  const paired = new Map<string, Sides>();
  const pairDoc = async (anchor: ExtractedDocument, doc: ExtractedDocument) => {
    let sides = paired.get(doc.id);
    if (!sides) {
      sides = await pairWith(anchor.lines, doc.lines, fuzzy, cfg.fuzzyThreshold);
      paired.set(doc.id, sides);
    }
    return sides;
  };

  /** Same vendor, same total, different number: a resend, or a second real bill? (M8 AC-7) */
  const isResend = async (
    inv: ExtractedDocument,
    original: ExtractedDocument,
    earlier: readonly ExtractedDocument[],
  ): Promise<boolean> => {
    const order = orderOf.get(inv.id);
    if (!order) return true;
    const { po, receipts } = order;
    if (orderOf.get(original.id) !== order) return !(po && receipts.length > 0);
    if (!po || !wanted.has(order.group)) return true;

    // Same order: is there anything left for this invoice to bill?
    const open = new Map(po.lines.map((l) => [l.lineNo, receipts.length > 0 ? 0 : l.qty]));
    const add = async (doc: ExtractedDocument, sign: 1 | -1) => {
      for (const [lineNo, side] of await pairDoc(po, doc))
        for (const l of side.lines) open.set(lineNo, open.get(lineNo)! + sign * l.qty);
    };
    for (const r of receipts) await add(r, 1);
    for (const e of earlier) if (orderOf.get(e.id) === order) await add(e, -1);
    let expected = 0;
    for (const [lineNo, side] of await pairDoc(po, inv)) {
      const billed = side.lines.reduce((n, l) => n + l.qty, 0);
      expected += Math.min(billed, Math.max(0, open.get(lineNo)!));
    }
    const total = inv.lines.reduce((n, l) => n + l.qty, 0);
    return expected < total * cfg.splitBillShare;
  };
  const duplicateOf = await findDuplicates(
    docs.filter((d) => d.type === 'INVOICE'),
    cfg.duplicateWindowDays,
    isResend,
  );

  const out: MatchGroup[] = [];
  for (const { group: g, po, receipts, repeats } of orders) {
    if (!wanted.has(g)) continue;
    const allInvoices = g.docs.filter((d) => d.type === 'INVOICE');
    const invoices = allInvoices.filter((d) => !duplicateOf.has(d.id)).sort(byDate);
    const present = [...(po ? [po] : []), ...receipts, ...invoices];
    const exceptions: MatchException[] = [];
    const notes = [
      ...g.notes,
      ...repeats.map(
        (r) => `Receiving report ${r.docNumber} was uploaded more than once; it is counted once.`,
      ),
    ];

    for (const d of allInvoices) {
      const original = duplicateOf.get(d.id);
      if (original) exceptions.push(duplicateInvoice(d, original));
    }

    const missing = [!po && 'po', !receipts.length && 'rr', !invoices.length && 'invoice'].filter(
      Boolean,
    ) as ('po' | 'rr' | 'invoice')[];
    // Lines are linked whenever two documents exist, so a clerk can see them side by side.
    const anchor = po ?? (invoices.length > 0 ? receipts[0] : undefined);
    if (anchor) for (const d of present) if (d.id !== anchor.id) await pairDoc(anchor, d);
    const links = anchor
      ? linkLines(anchor, receipts, invoices, (d) => paired.get(d.id) ?? NO_SIDES)
      : [];
    const lineMatches =
      present.length < 2
        ? []
        : links.map((l) => ({
            ...(l.po ? { po: { docId: po!.id, lineNo: l.po.lineNo } } : {}),
            rr: l.rr.map(ref),
            inv: l.inv.map(ref),
            method: l.method,
            ...(l.confidence !== undefined ? { confidence: l.confidence } : {}),
            ...(l.reason !== undefined ? { reason: l.reason } : {}),
          }));

    if (missing.length > 0) {
      // An incomplete set can't be 3-way matched: only the missing document is reported.
      for (const m of missing)
        exceptions.unshift(missingDocument(g.poNumber, m, present, invoices));
    } else {
      for (const link of links) exceptions.push(...lineExceptions(link, po!, cfg));
    }

    out.push({
      poNumber: g.poNumber,
      notes,
      documents: g.docs.map((d) => ({
        id: d.id,
        role:
          duplicateOf.has(d.id) || repeats.includes(d)
            ? 'duplicate'
            : d.type === 'PO'
              ? 'po'
              : d.type === 'RR'
                ? 'rr'
                : 'invoice',
      })),
      lineMatches,
      exceptions,
    });
  }

  return { groups: out, unassigned };
}
