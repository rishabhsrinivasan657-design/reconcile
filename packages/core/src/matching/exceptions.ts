import { Decimal, toCents } from '../schemas/money.ts';
import type { ExtractedDocument, ExtractedLine } from '../schemas/extracted.ts';
import type { MatchConfig } from './config.ts';
import type { DocLine, PairLink } from './pair.ts';
import type { MatchException } from './types.ts';

/** "$1,234.50" */
export function usd(value: Decimal.Value): string {
  const d = new Decimal(value);
  const [int, frac] = d.abs().toFixed(2).split('.');
  return `${d.isNegative() ? '-' : ''}$${int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

const units = (n: number) => `${n} unit${n === 1 ? '' : 's'}`;

export function qtyEqual(a: number, b: number, ordered: number, cfg: MatchConfig): boolean {
  return Math.abs(a - b) <= Math.max(cfg.qtyTolerance.abs, cfg.qtyTolerance.pct * ordered);
}

export function priceEqual(pInv: string, pPo: string, cfg: MatchConfig): boolean {
  const tol = Decimal.max(cfg.priceTolerance.abs, new Decimal(pPo).times(cfg.priceTolerance.pct));
  return new Decimal(pInv).minus(pPo).abs().lessThanOrEqualTo(tol);
}

function lineTotal(l: ExtractedLine): string {
  return l.lineTotal ?? toCents(new Decimal(l.unitPrice ?? 0).times(l.qty));
}

function shortName(l: ExtractedLine) {
  return `${l.sku ? `${l.sku}, ` : ''}${l.description}`;
}

const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0);

/** "10", or "10 (6 + 4)" when it comes from several lines. */
const qtyText = (lines: readonly DocLine[]) => {
  const total = sum(lines.map((l) => l.line.qty));
  return lines.length > 1 ? `${total} (${lines.map((l) => l.line.qty).join(' + ')})` : `${total}`;
};

/** How many of the units [from, to) fall inside [lo, hi). */
const overlap = (from: number, to: number, lo: number, hi: number) =>
  Math.max(0, Math.min(to, hi) - Math.max(from, lo));

/**
 * PRD FR-09 for one ordered item, with tolerances (M2 AC-4, AC-5). Deliveries and invoice lines
 * are added up; billed units are numbered in billing order, so the extra ones are the last billed
 * (ADR-0017). Each billed unit is counted once. Written from the PRD, independently of the
 * generator's answer-key code (ADR-0008).
 */
export function lineExceptions(
  link: PairLink,
  po: ExtractedDocument,
  cfg: MatchConfig,
): MatchException[] {
  const involving = (rr: readonly DocLine[], inv: readonly DocLine[]) => {
    const lines = [
      ...(link.po ? [{ docId: po.id, lineNo: link.po.lineNo }] : []),
      ...[...rr, ...inv].map((l) => ({ docId: l.doc.id, lineNo: l.line.lineNo })),
    ];
    return { lines, documentIds: [...new Set(lines.map((l) => l.docId))] };
  };
  const all = involving(link.rr, link.inv);

  if (!link.po) {
    return [
      ...link.inv.map(({ doc, line }): MatchException => {
        const amount = lineTotal(line);
        return {
          ...involving([], [{ doc, line }]),
          type: 'UNMATCHED_LINE',
          amount,
          informational: false,
          explanation: `Invoice line ${line.lineNo} (${shortName(line)}) matches nothing on the PO (${usd(amount)}).`,
        };
      }),
      ...link.rr.map(({ doc, line }): MatchException => ({
        ...involving([{ doc, line }], []),
        type: 'UNMATCHED_LINE',
        amount: '0.00',
        informational: true,
        explanation: `Receiving line ${line.lineNo} (${shortName(line)}) matches nothing on the PO.`,
      })),
    ];
  }
  if (link.inv.length === 0) {
    return [
      {
        ...all,
        type: 'UNMATCHED_LINE',
        amount: '0.00',
        informational: true,
        explanation: `PO line ${link.po.lineNo} (${shortName(link.po)}) was never invoiced.`,
      },
    ];
  }

  const o = link.po.qty;
  const r = sum(link.rr.map((l) => l.line.qty));
  const b = sum(link.inv.map((l) => l.line.qty));
  const pPo = link.po.unitPrice ?? '0';
  let next = 0;
  const bills = link.inv.map((l) => {
    const from = next;
    next += l.line.qty;
    return { ...l, price: l.line.unitPrice ?? '0', from, to: next };
  });
  /** What the billed units numbered [lo, hi) cost. */
  const cost = (lo: number, hi: number) =>
    toCents(
      bills.reduce(
        (t, l) => t.plus(new Decimal(l.price).times(overlap(l.from, l.to, lo, hi))),
        new Decimal(0),
      ),
    );
  const received = qtyText(link.rr);
  const prices = [...new Set(bills.map((l) => usd(l.price)))].join(' and ');
  const billed = `${qtyText(link.inv)} at ${prices}`;
  const out: MatchException[] = [];

  const short = r < o && !qtyEqual(r, o, o, cfg);
  const over = r > o && !qtyEqual(r, o, o, cfg);
  const billedBeyond = b > r && !qtyEqual(b, r, o, cfg);

  if (short) {
    if (billedBeyond) {
      const amount = cost(r, b);
      out.push({
        ...all,
        type: 'SHORT_SHIP',
        amount,
        informational: false,
        explanation: `Ordered ${o}, received ${received}, billed ${billed}: billed for ${units(b - r)} that never arrived (${usd(amount)}).`,
      });
    } else {
      out.push({
        ...all,
        type: 'SHORT_SHIP',
        amount: '0.00',
        informational: true,
        explanation: `Ordered ${o}, received ${received}; the invoice bills only what arrived. No overcharge.`,
      });
    }
  } else if (over) {
    const paidUnordered = Math.min(b, r) - o;
    if (paidUnordered > 0 && !qtyEqual(Math.min(b, r), o, o, cfg)) {
      const amount = cost(o, Math.min(b, r));
      out.push({
        ...all,
        type: 'OVER_SHIP',
        amount,
        informational: false,
        explanation: `Ordered ${o}, received ${received}, billed ${billed}: paying for ${units(paidUnordered)} nobody ordered (${usd(amount)}).`,
      });
    } else {
      out.push({
        ...all,
        type: 'OVER_SHIP',
        amount: '0.00',
        informational: true,
        explanation: `Ordered ${o}, received ${received}; the invoice bills only what was ordered. Extra stock arrived unbilled.`,
      });
    }
  }
  if (!short && billedBeyond) {
    const amount = cost(r, b);
    out.push({
      ...all,
      type: 'QTY_BILLED_NOT_RECEIVED',
      amount,
      informational: false,
      explanation: `Received ${received}, billed ${billed}: billed for ${units(b - r)} beyond what arrived (${usd(amount)}).`,
    });
  }
  // One per invoice line, so an overcharge can't hide behind an undercharge on another invoice.
  for (const l of bills) {
    if (priceEqual(l.price, pPo, cfg)) continue;
    const price = new Decimal(l.price);
    const qty = overlap(l.from, l.to, 0, r);
    const amount = toCents(price.minus(pPo).times(qty));
    const pct = price.minus(pPo).dividedBy(pPo).times(100).toDecimalPlaces(1);
    const which = bills.length > 1 ? `invoice ${l.doc.docNumber} line ${l.line.lineNo}` : 'invoice';
    out.push({
      ...involving(link.rr, [l]),
      type: 'PRICE_VARIANCE',
      amount,
      informational: false,
      explanation: `PO price ${usd(pPo)}, ${which} ${usd(l.price)} (${pct.isPositive() ? '+' : ''}${pct.toString()}%) on ${units(qty)} received (${usd(amount)}).`,
    });
  }
  return out;
}

const DOC_NAMES = { po: 'purchase order', rr: 'receiving report', invoice: 'invoice' } as const;

export function missingDocument(
  poNumber: string,
  missing: 'po' | 'rr' | 'invoice',
  present: ExtractedDocument[],
  invoices: readonly ExtractedDocument[],
): MatchException {
  // Nothing can be verified, so everything billed for the order is at risk.
  const atRisk = toCents(invoices.reduce((t, i) => t.plus(i.total ?? 0), new Decimal(0)));
  const why =
    missing === 'rr'
      ? `receipt of the ${usd(atRisk)} invoiced can't be verified`
      : missing === 'po'
        ? `the ${usd(atRisk)} invoice has no authorizing order`
        : 'nothing has been billed yet';
  return {
    type: 'MISSING_DOCUMENT',
    lines: [],
    documentIds: present.map((d) => d.id),
    missing,
    amount: atRisk,
    informational: missing === 'invoice',
    explanation: `No ${DOC_NAMES[missing]} for ${poNumber}: ${why}.`,
  };
}

export function duplicateInvoice(
  dup: ExtractedDocument,
  original: ExtractedDocument,
): MatchException {
  const amount = dup.total ?? '0.00';
  return {
    type: 'DUPLICATE_INVOICE',
    lines: [],
    documentIds: [original.id, dup.id],
    amount,
    informational: false,
    explanation: `Invoice ${dup.docNumber} from ${dup.vendorName} arrived twice (${original.date} and ${dup.date}); second copy ${usd(amount)}.`,
  };
}
