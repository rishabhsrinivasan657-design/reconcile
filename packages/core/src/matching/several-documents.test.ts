import { describe, expect, it } from 'vitest';
import type { ExtractedDocument } from '../schemas/extracted.ts';
import { matchDocuments } from './index.ts';
import { doc } from './test-helpers.ts';

const AB = 'Sunpeak Crunchy Almond Butter, 12 oz';
const PB = 'Sunpeak Creamy Peanut Butter, 16 oz';
type Line = Parameters<typeof doc>[2][number];

const ab = (qty: number, price?: string): Line =>
  ['SP-1', AB, qty, ...(price ? [price] : [])] as Line;
const pb = (qty: number, price?: string): Line =>
  ['SP-2', PB, qty, ...(price ? [price] : [])] as Line;
const po = (...lines: Line[]) => doc('po', 'PO', lines);
const rr = (id: string, ...lines: Line[]) => doc(id, 'RR', lines);
const inv = (id: string, date: string, lines: Line[], extra: Partial<ExtractedDocument> = {}) =>
  doc(id, 'INVOICE', lines, {
    date,
    total: lines.reduce((s, l) => s + l[2] * Number(l[3]), 0).toFixed(2),
    ...extra,
  });

async function problems(docs: ExtractedDocument[], poNumber = 'HP-PO-1') {
  const g = (await matchDocuments(docs)).groups.find((x) => x.poNumber === poNumber)!;
  return g.exceptions.map((e) => `${e.type} ${e.amount}${e.informational ? ' info' : ''}`);
}

describe('several invoices for one order (M8 AC-4)', () => {
  it('flags the $32 that used to be missed: the second invoice bills 4 units too many', async () => {
    expect(
      await problems([
        po(ab(10, '5.00'), pb(10, '8.00')),
        rr('rr', ab(10), pb(10)),
        inv('a', '2026-03-02', [ab(10, '5.00')]),
        inv('b', '2026-03-05', [pb(14, '8.00')]),
      ]),
    ).toEqual(['QTY_BILLED_NOT_RECEIVED 32.00']);
  });

  it('the last units billed are the extra ones: $36 + $4, whatever the upload order', async () => {
    const a = inv('z-first', '2026-03-02', [ab(6, '8.00')]);
    const b = inv('a-second', '2026-03-09', [ab(8, '9.00')]);
    const base = [po(ab(10, '8.00')), rr('rr', ab(10))];
    const want = ['QTY_BILLED_NOT_RECEIVED 36.00', 'PRICE_VARIANCE 4.00'];
    expect(await problems([...base, a, b])).toEqual(want);
    expect(await problems([b, a, ...base])).toEqual(want);
  });

  it('an overcharge on one invoice is not hidden by an undercharge on the other', async () => {
    const g = (
      await matchDocuments([
        po(ab(10, '8.00')),
        rr('rr', ab(10)),
        inv('a', '2026-03-02', [ab(5, '9.00')]),
        inv('b', '2026-03-09', [ab(5, '7.00')]),
      ])
    ).groups[0]!;
    expect(g.exceptions.map((e) => [e.type, e.amount, e.lines.at(-1)!.docId])).toEqual([
      ['PRICE_VARIANCE', '5.00', 'a'],
      ['PRICE_VARIANCE', '-5.00', 'b'],
    ]);
  });

  it('two equal halves are a split bill, not a duplicate', async () => {
    expect(
      await problems([
        po(ab(10, '5.00'), pb(10, '8.00')),
        rr('rr', ab(10), pb(10)),
        inv('a', '2026-03-02', [ab(5, '5.00'), pb(5, '8.00')]),
        inv('b', '2026-03-09', [ab(5, '5.00'), pb(5, '8.00')]),
      ]),
    ).toEqual([]);
  });

  it('a missing receiving report puts every invoice at risk', async () => {
    expect(
      await problems([
        po(ab(10, '5.00')),
        inv('a', '2026-03-02', [ab(4, '5.00')]),
        inv('b', '2026-03-09', [ab(6, '5.00')]),
      ]),
    ).toEqual(['MISSING_DOCUMENT 50.00']);
  });
});

describe('several deliveries for one order (M8 AC-5)', () => {
  const order = po(ab(10, '5.00'));
  const bill = inv('a', '2026-03-09', [ab(10, '5.00')]);

  it('6 + 4 of 10 is complete; 6 + 3 is one short', async () => {
    expect(await problems([order, rr('r1', ab(6)), rr('r2', ab(4)), bill])).toEqual([]);
    expect(await problems([order, rr('r1', ab(6)), rr('r2', ab(3)), bill])).toEqual([
      'SHORT_SHIP 5.00',
    ]);
  });

  it('the same delivery report twice counts once, with a note', async () => {
    const again = { ...rr('r1-scan', ab(5)), docNumber: 'RR-r1' };
    const result = await matchDocuments([order, rr('r1', ab(5)), again, bill]);
    const g = result.groups[0]!;
    expect(g.exceptions.map((e) => [e.type, e.amount])).toEqual([['SHORT_SHIP', '25.00']]);
    expect(g.notes.join(' ')).toMatch(/RR-r1.*counted once/);
    expect(g.documents.find((d) => d.id === 'r1-scan')!.role).toBe('duplicate');
  });
});

describe('the same item on several lines (M8 AC-6)', () => {
  const base = [po(ab(10, '5.00'), pb(3, '8.00')), rr('rr', ab(10), pb(3))];
  it.each([
    ['with item codes', 'SP-1'],
    ['without item codes', undefined],
  ])('adds the lines up %s', async (_, sku) => {
    const line = (qty: number): Line => [sku, AB, qty, '5.00'];
    const bill = (second: number) => inv('a', '2026-03-02', [line(5), pb(3, '8.00'), line(second)]);
    expect(await problems([...base, bill(5)])).toEqual([]);
    expect(await problems([...base, bill(7)])).toEqual(['QTY_BILLED_NOT_RECEIVED 10.00']);
  });

  it('adds up repeated delivery lines too', async () => {
    expect(
      await problems([
        po(ab(10, '5.00')),
        rr('rr', ab(4), ab(6)),
        inv('a', '2026-03-02', [ab(10, '5.00')]),
      ]),
    ).toEqual([]);
  });

  it('an order that lists an item twice still pairs one line each', async () => {
    expect(
      await problems([
        po(ab(4, '5.00'), ab(6, '5.00')),
        rr('rr', ab(4), ab(6)),
        inv('a', '2026-03-02', [ab(4, '5.00'), ab(6, '5.00')]),
      ]),
    ).toEqual([]);
  });
});

describe('same total, different invoice number (M8 AC-7)', () => {
  const order = (n: string) => ({ ...po(ab(10, '5.00')), id: `po-${n}`, docNumber: n });
  const delivery = (n: string) => ({ ...rr(`rr-${n}`, ab(10)), poNumber: n });
  const bill = (n: string, id: string, date: string) =>
    inv(id, date, [ab(10, '5.00')], { poNumber: n });

  it('a repeat order with its own delivery is not a duplicate', async () => {
    const docs = [
      ...['HP-PO-1', 'HP-PO-77'].flatMap((n) => [order(n), delivery(n)]),
      bill('HP-PO-1', 'a', '2026-03-02'),
      bill('HP-PO-77', 'b', '2026-03-16'),
    ];
    expect(await problems(docs, 'HP-PO-1')).toEqual([]);
    expect(await problems(docs, 'HP-PO-77')).toEqual([]);
  });

  it.each([
    ['order', [delivery('HP-PO-77')]],
    ['delivery', [order('HP-PO-77')]],
  ])('it is a duplicate when the other order has no %s document', async (_, present) => {
    const docs = [
      order('HP-PO-1'),
      delivery('HP-PO-1'),
      ...present,
      bill('HP-PO-1', 'a', '2026-03-02'),
      bill('HP-PO-77', 'b', '2026-03-16'),
    ];
    expect(await problems(docs, 'HP-PO-77')).toContain('DUPLICATE_INVOICE 50.00');
  });

  it('a resend with a new number for the same order is a duplicate', async () => {
    expect(
      await problems([
        po(ab(10, '5.00')),
        rr('rr', ab(10)),
        inv('a', '2026-03-02', [ab(10, '5.00')]),
        inv('b', '2026-03-16', [ab(10, '5.00')]),
      ]),
    ).toEqual(['DUPLICATE_INVOICE 50.00']);
  });

  it.each([
    [12, ['OVER_SHIP 0.00 info', 'DUPLICATE_INVOICE 50.00']], // 2 of 10 units left to bill
    [16, ['OVER_SHIP 30.00', 'QTY_BILLED_NOT_RECEIVED 20.00']], // 6 of 10: more than half
  ])('with %i received, half of the second bill decides', async (received, want) => {
    const got = await problems([
      po(ab(10, '5.00')),
      rr('rr', ab(received)),
      inv('a', '2026-03-02', [ab(10, '5.00')]),
      inv('b', '2026-03-16', [ab(10, '5.00')]),
    ]);
    expect(got.sort()).toEqual([...want].sort());
  });
});

describe('two problems on one line (M8 AC-8)', () => {
  it.each([
    [10, 8, 10, ['SHORT_SHIP 12.00', 'PRICE_VARIANCE 8.00']],
    [10, 12, 12, ['OVER_SHIP 12.00', 'PRICE_VARIANCE 12.00']],
    [10, 10, 13, ['QTY_BILLED_NOT_RECEIVED 18.00', 'PRICE_VARIANCE 10.00']],
  ])('ordered %i, received %i, billed %i at $6 instead of $5', async (o, r, b, want) => {
    expect(
      await problems([po(ab(o, '5.00')), rr('rr', ab(r)), inv('a', '2026-03-02', [ab(b, '6.00')])]),
    ).toEqual(want);
  });
});

describe('asking about one order (M8 design §3)', () => {
  it('only pairs that order, so other orders cost no AI calls', async () => {
    const asked: string[] = [];
    const other = [
      { ...po([undefined, PB, 3, '8.00']), id: 'po2', docNumber: 'HP-PO-99' },
      { ...rr('rr2', [undefined, PB, 3]), poNumber: 'HP-PO-99' },
    ];
    const result = await matchDocuments(
      [po([undefined, AB, 10, '5.00']), rr('rr', [undefined, AB, 10]), ...other],
      {
        only: (g) => g.docs.some((d) => d.id === 'po'),
        fuzzy: (left) => {
          asked.push(left[0]!.description);
          return [];
        },
      },
    );
    expect(result.groups.map((g) => g.poNumber)).toEqual(['HP-PO-1']);
    expect(asked).toEqual([AB]);
  });
});
