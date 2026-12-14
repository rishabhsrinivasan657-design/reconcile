import type { ExtractedDocument, ExtractedLine } from '../schemas/extracted.ts';
import { normalizeSku } from './normalize.ts';
import type { FuzzyMatcher } from './types.ts';

/** A line and the document it's on. */
export interface DocLine {
  doc: ExtractedDocument;
  line: ExtractedLine;
}

/** One ordered item with all its delivery and invoice lines, earliest document first. */
export interface PairLink {
  po?: ExtractedLine;
  rr: DocLine[];
  inv: DocLine[];
  method: 'SKU' | 'FUZZY';
  confidence?: number;
  reason?: string;
}

/** What one document has for a line of the anchor document (usually the PO). */
interface Side {
  lines: ExtractedLine[];
  fuzzy?: { score: number; reason: string };
}
export type Sides = Map<number, Side>;

const sameSku = (a: ExtractedLine, b: ExtractedLine) =>
  Boolean(a.sku && b.sku && normalizeSku(a.sku) === normalizeSku(b.sku));
// Two lines that both carry SKUs and don't match are different products.
const skuConflict = (a: ExtractedLine, b: ExtractedLine) =>
  Boolean(a.sku && b.sku) && !sameSku(a, b);
const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** Two lines of one document that name the same item: same SKU, or the same words and unit. */
const repeats = (a: ExtractedLine, b: ExtractedLine) =>
  a.sku && b.sku
    ? sameSku(a, b)
    : plain(a.description) === plain(b.description) && a.uom.toUpperCase() === b.uom.toUpperCase();

/**
 * Pair the anchor's lines with lines on another document: exact SKU first, then fuzzy, one to one
 * (M2 AC-3). Leftover lines that repeat an already paired line then join it (M8 AC-6).
 */
export async function pairWith(
  anchor: readonly ExtractedLine[],
  others: readonly ExtractedLine[],
  fuzzy: FuzzyMatcher,
  threshold: number,
): Promise<Sides> {
  const result: Sides = new Map();
  const used = new Set<number>();
  const pair = (lineNo: number, other: ExtractedLine, f?: Side['fuzzy']) => {
    result.set(lineNo, { lines: [other], ...(f ? { fuzzy: f } : {}) });
    used.add(other.lineNo);
  };
  const joinRepeats = () => {
    for (const o of others) {
      if (used.has(o.lineNo)) continue;
      const side = [...result.values()].find((s) => repeats(s.lines[0]!, o));
      if (!side) continue;
      side.lines.push(o);
      side.lines.sort((a, b) => a.lineNo - b.lineNo);
      used.add(o.lineNo);
    }
  };

  for (const a of anchor) {
    const hit = others.find((o) => !used.has(o.lineNo) && sameSku(a, o));
    if (hit) pair(a.lineNo, hit);
  }
  joinRepeats();

  const left = anchor.filter((a) => !result.has(a.lineNo));
  const right = others.filter((o) => !used.has(o.lineNo));
  if (left.length === 0 || right.length === 0) return result;

  const candidates = (await fuzzy(left, right))
    .filter((c) => c.score >= threshold)
    .filter((c) => {
      const a = left.find((l) => l.lineNo === c.left);
      const b = right.find((l) => l.lineNo === c.right);
      return a && b && !skuConflict(a, b);
    })
    .sort((x, y) => y.score - x.score || x.left - y.left || x.right - y.right);
  for (const c of candidates) {
    if (result.has(c.left) || used.has(c.right)) continue;
    const other = right.find((l) => l.lineNo === c.right)!;
    // A repeat of a better pairing joins that one below; it doesn't settle for another item.
    const better = [...result.values()].some(
      (s) => s.fuzzy && s.fuzzy.score > c.score && repeats(s.lines[0]!, other),
    );
    if (!better) pair(c.left, other, { score: c.score, reason: c.reason });
  }
  joinRepeats();
  return result;
}

/**
 * Combine each document's pairings into one link per anchor line. The anchor is the PO, or the
 * first receiving report when the PO is missing (line matches are still shown then; the only
 * exception raised is MISSING_DOCUMENT). Lines that pair with nothing become links of their own.
 */
export function linkLines(
  anchor: ExtractedDocument,
  receipts: readonly ExtractedDocument[],
  invoices: readonly ExtractedDocument[],
  sidesOf: (doc: ExtractedDocument) => Sides,
): PairLink[] {
  const others = [...receipts, ...invoices].filter((d) => d.id !== anchor.id);
  const linesFor = (docs: readonly ExtractedDocument[], lineNo: number): DocLine[] =>
    docs
      .filter((d) => d.id !== anchor.id)
      .flatMap((doc) => (sidesOf(doc).get(lineNo)?.lines ?? []).map((line) => ({ doc, line })));

  const links = anchor.lines.map((l): PairLink => {
    const rr = linesFor(receipts, l.lineNo);
    const inv = linesFor(invoices, l.lineNo);
    const fuzzies = others.flatMap((d) => sidesOf(d).get(l.lineNo)?.fuzzy ?? []);
    return {
      ...(anchor.type === 'PO' ? { po: l } : {}),
      rr: anchor.type === 'RR' ? [{ doc: anchor, line: l }, ...rr] : rr,
      inv,
      method: fuzzies.length ? 'FUZZY' : 'SKU',
      ...(fuzzies.length
        ? {
            confidence: Math.min(...fuzzies.map((f) => f.score)),
            reason: fuzzies.map((f) => f.reason).join(' | '),
          }
        : {}),
    };
  });
  for (const doc of others) {
    const used = new Set([...sidesOf(doc).values()].flatMap((s) => s.lines.map((l) => l.lineNo)));
    for (const line of doc.lines.filter((l) => !used.has(l.lineNo)))
      links.push({
        rr: doc.type === 'RR' ? [{ doc, line }] : [],
        inv: doc.type === 'INVOICE' ? [{ doc, line }] : [],
        method: 'SKU',
      });
  }
  return links;
}
