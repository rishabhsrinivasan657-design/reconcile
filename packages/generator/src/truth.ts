import {
  Decimal,
  lineKey,
  toCents,
  type ExceptionType,
  type TruthException,
  type TruthLineMatch,
} from '@reconcile/core';
import type { DocSpec, LineLink, LineSpec, SetSpec } from './model.ts';

/** PRD default price tolerance: prices within max($0.01, 0.5%) count as equal. */
export const PRICE_TOLERANCE = { abs: '0.01', pct: '0.005' } as const;

export interface LineImpact {
  type: ExceptionType;
  amount: string;
  informational: boolean;
}

/** One invoice line of an ordered item. Lines must be in billing order (earliest first). */
export interface Bill {
  qty: number;
  price: string;
}

/**
 * PRD FR-09 for one ordered item: each billed unit is counted at most once (ADR-0017).
 * o = ordered, r = received (all deliveries), bills = its invoice lines, pPo = PO unit price.
 * `bill` on a result is the index of the one invoice line it concerns.
 *
 * This is the generator's own implementation of the rules (ADR-0008): it walks through the billed
 * units one by one. The matching engine computes the same amounts with ranges, so the two can
 * catch each other's bugs.
 */
export function itemImpacts(
  o: number,
  r: number,
  bills: readonly Bill[],
  pPo: string,
): (LineImpact & { bill?: number })[] {
  let notReceived = new Decimal(0);
  let notOrdered = new Decimal(0);
  const overcharge = bills.map(() => new Decimal(0));
  let unit = 0;
  let paidUnordered = false;
  bills.forEach((bill, i) => {
    for (let n = 0; n < bill.qty; n++) {
      unit++;
      if (unit > r) {
        notReceived = notReceived.plus(bill.price);
        continue;
      }
      if (unit > o) {
        notOrdered = notOrdered.plus(bill.price);
        paidUnordered = true;
      }
      overcharge[i] = overcharge[i]!.plus(bill.price).minus(pPo);
    }
  });

  const out: (LineImpact & { bill?: number })[] = [];
  const extra = unit > r;
  if (r < o) out.push({ type: 'SHORT_SHIP', amount: toCents(notReceived), informational: !extra });
  if (r > o)
    out.push({ type: 'OVER_SHIP', amount: toCents(notOrdered), informational: !paidUnordered });
  if (r >= o && extra)
    out.push({
      type: 'QTY_BILLED_NOT_RECEIVED',
      amount: toCents(notReceived),
      informational: false,
    });
  const tolerance = Decimal.max(PRICE_TOLERANCE.abs, new Decimal(pPo).times(PRICE_TOLERANCE.pct));
  bills.forEach((bill, i) => {
    if (new Decimal(bill.price).minus(pPo).abs().greaterThan(tolerance))
      out.push({
        type: 'PRICE_VARIANCE',
        amount: toCents(overcharge[i]!),
        informational: false,
        bill: i,
      });
  });
  return out;
}

/** The common case: one delivery and one invoice line. */
export const lineImpacts = (o: number, r: number, b: number, pPo: string, pInv: string) =>
  itemImpacts(o, r, [{ qty: b, price: pInv }], pPo).map(
    ({ type, amount, informational }): LineImpact => ({ type, amount, informational }),
  );

const doc = (set: SetSpec, role: string): DocSpec | undefined =>
  set.docs.find((d) => d.role === role);

const roleIn = (key: string) => key.split(':')[0]!;

function lineAt(set: SetSpec, key: string): LineSpec {
  const [role, lineNo] = key.split(':');
  return doc(set, role!)!.lines[Number(lineNo) - 1]!;
}

/** Expected exceptions for a set, derived from how it was constructed, never from a matcher. */
export function expectedExceptions(set: SetSpec): TruthException[] {
  const inv1 = doc(set, 'inv-1');
  const out: TruthException[] = [];

  // An incomplete set can't be 3-way matched: only the missing document is reported.
  if (set.missingRole) {
    const atRisk = set.missingRole === 'inv-1' ? '0.00' : (inv1?.total ?? '0.00');
    out.push({
      type: 'MISSING_DOCUMENT',
      lineKeys: [],
      documentRoles: [set.missingRole],
      amount: atRisk,
      informational: set.missingRole === 'inv-1',
    });
    return out;
  }

  const report = (lineKeys: string[], impact: LineImpact) =>
    out.push({ ...impact, lineKeys, documentRoles: [...new Set(lineKeys.map(roleIn))] });
  for (const link of set.links) {
    const { po, rr, inv } = link;
    if (!po) {
      for (const key of inv)
        report([key], {
          type: 'UNMATCHED_LINE',
          amount: lineAt(set, key).lineTotal!,
          informational: false,
        });
      continue;
    }
    if (inv.length === 0) {
      report([po, ...rr], { type: 'UNMATCHED_LINE', amount: '0.00', informational: true });
      continue;
    }
    const ordered = lineAt(set, po);
    const received = rr.reduce((n, k) => n + lineAt(set, k).qty, 0);
    const bills = inv.map((k) => ({ qty: lineAt(set, k).qty, price: lineAt(set, k).unitPrice! }));
    for (const { bill, ...impact } of itemImpacts(
      ordered.qty,
      received,
      bills,
      ordered.unitPrice!,
    )) {
      // A wrong price belongs to one invoice line; a wrong quantity to all of them together.
      report([po, ...rr, ...(bill === undefined ? inv : [inv[bill]!])], impact);
    }
  }

  // A second invoice is either a duplicate or the rest of a split bill (then its lines are linked).
  const inv2 = doc(set, 'inv-2');
  if (inv2 && !set.links.some((l) => l.inv.some((k) => roleIn(k) === 'inv-2'))) {
    out.push({
      type: 'DUPLICATE_INVOICE',
      lineKeys: [],
      documentRoles: ['inv-1', 'inv-2'],
      amount: inv2.total!,
      informational: false,
    });
  }
  return out;
}

export const expectedLineMatches = (set: SetSpec): TruthLineMatch[] =>
  set.links.map((l: LineLink) => ({ ...l }));
