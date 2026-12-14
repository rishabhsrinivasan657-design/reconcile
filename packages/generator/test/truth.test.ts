import { describe, expect, it } from 'vitest';
import { itemImpacts, lineImpacts } from '../src/truth.ts';

/** Every row of the M1 design §6.5 / PRD FR-09 table (M1 AC-13). */
describe('lineImpacts: count each billed unit once', () => {
  const same = '5.00';

  it('clean line raises nothing', () => {
    expect(lineImpacts(10, 10, 10, same, same)).toEqual([]);
  });

  it('short-ship billed in full: SHORT_SHIP carries the over-billing', () => {
    expect(lineImpacts(10, 8, 10, same, same)).toEqual([
      { type: 'SHORT_SHIP', amount: '10.00', informational: false },
    ]);
  });

  it('short-ship billed correctly: informational, $0', () => {
    expect(lineImpacts(10, 8, 8, same, same)).toEqual([
      { type: 'SHORT_SHIP', amount: '0.00', informational: true },
    ]);
  });

  it('over-ship billed for everything received: paying for unordered goods', () => {
    expect(lineImpacts(10, 12, 12, same, same)).toEqual([
      { type: 'OVER_SHIP', amount: '10.00', informational: false },
    ]);
  });

  it('over-ship billed only for what was ordered: informational', () => {
    expect(lineImpacts(10, 12, 10, same, same)).toEqual([
      { type: 'OVER_SHIP', amount: '0.00', informational: true },
    ]);
  });

  it('billed but not received (received in full)', () => {
    expect(lineImpacts(10, 10, 13, same, same)).toEqual([
      { type: 'QTY_BILLED_NOT_RECEIVED', amount: '15.00', informational: false },
    ]);
  });

  it('over-ship and billed beyond received: ranges never overlap', () => {
    // ordered 10, received 12, billed 15 → 2 unordered units paid + 3 billed-not-received.
    expect(lineImpacts(10, 12, 15, same, same)).toEqual([
      { type: 'OVER_SHIP', amount: '10.00', informational: false },
      { type: 'QTY_BILLED_NOT_RECEIVED', amount: '15.00', informational: false },
    ]);
  });

  it('price variance applies only to received units; undercharge is negative', () => {
    expect(lineImpacts(10, 10, 10, '4.80', '5.00')).toEqual([
      { type: 'PRICE_VARIANCE', amount: '2.00', informational: false },
    ]);
    expect(lineImpacts(10, 10, 10, '5.00', '4.50')).toEqual([
      { type: 'PRICE_VARIANCE', amount: '-5.00', informational: false },
    ]);
  });

  it('price noise inside tolerance raises nothing; just outside does (AC-16)', () => {
    expect(lineImpacts(10, 10, 10, '30.00', '30.15')).toEqual([]);
    expect(lineImpacts(10, 10, 10, '1.00', '0.99')).toEqual([]);
    expect(lineImpacts(10, 10, 10, '30.00', '30.16')).toEqual([
      { type: 'PRICE_VARIANCE', amount: '1.60', informational: false },
    ]);
  });

  it('worked example: ordered 10, received 8, billed 10 at $5.00 vs PO $4.80 = $11.60', () => {
    const impacts = lineImpacts(10, 8, 10, '4.80', '5.00');
    expect(impacts).toEqual([
      { type: 'SHORT_SHIP', amount: '10.00', informational: false },
      { type: 'PRICE_VARIANCE', amount: '1.60', informational: false },
    ]);
    const total = impacts.reduce((s, i) => s + Number(i.amount), 0);
    expect(total.toFixed(2)).toBe('11.60');
  });
});

/** M8 AC-4, AC-8 / ADR-0017: several invoice lines for one item. */
describe('itemImpacts: the last billed units are the extra ones', () => {
  it('worked example: 6 at $8, then 8 at $9, for 10 ordered and received = $36 + $4', () => {
    const bills = [
      { qty: 6, price: '8.00' },
      { qty: 8, price: '9.00' },
    ];
    expect(itemImpacts(10, 10, bills, '8.00')).toEqual([
      { type: 'QTY_BILLED_NOT_RECEIVED', amount: '36.00', informational: false },
      { type: 'PRICE_VARIANCE', amount: '4.00', informational: false, bill: 1 },
    ]);
  });

  it.each([
    [10, 8, 10],
    [10, 10, 13],
    [10, 8, 8],
  ])('ordered %i, received %i, billed %i: amounts add up to billed minus fair price', (o, r, b) => {
    const total = lineImpacts(o, r, b, '5.00', '6.00').reduce((s, i) => s + Number(i.amount), 0);
    expect(total).toBe(b * 6 - Math.min(b, r) * 5);
  });
});
