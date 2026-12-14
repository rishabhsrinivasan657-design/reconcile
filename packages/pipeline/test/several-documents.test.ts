import type { ExtractedDocument } from '@reconcile/core';
import { seed } from '@reconcile/db/seed';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { matchPurchaseOrder } from '../src/match.ts';
import { db, hasInfra, reset } from './helpers.ts';

/** Orders with several deliveries or invoices, saved as if the AI had read them (M8). */
describe.skipIf(!hasInfra)('several documents per order (M8)', () => {
  const client = hasInfra ? db() : undefined!;
  afterAll(() => client?.$disconnect());
  beforeEach(async () => {
    await reset(client);
    await seed(client);
  });

  let n = 0;
  async function save(
    type: ExtractedDocument['type'],
    po: string,
    qty: number,
    extra: Partial<ExtractedDocument> = {},
  ) {
    const vendor = await client.vendor.findFirstOrThrow();
    const set = await client.documentSet.upsert({
      where: { poNumber: po },
      update: {},
      create: { poNumber: po, vendorId: vendor.id },
    });
    const docNumber = type === 'PO' ? po : `${type}-${++n}`;
    const row = await client.document.create({
      data: {
        setId: set.id,
        vendorId: vendor.id,
        type,
        docNumber,
        status: 'READY',
        sha256: `sha-${po}-${docNumber}`,
        storagePath: 'x',
        mimeType: 'application/pdf',
      },
    });
    const price = type === 'RR' ? {} : { unitPrice: '8.00', lineTotal: (8 * qty).toFixed(2) };
    const data: ExtractedDocument = {
      id: row.id,
      type,
      vendorName: vendor.name,
      docNumber,
      ...(type === 'PO' ? {} : { poNumber: po }),
      date: '2026-03-01',
      lines: [
        { lineNo: 1, sku: 'SP-1', description: 'Almond Butter, 12 oz', qty, uom: 'CS', ...price },
      ],
      ...(type === 'RR' ? {} : { total: (8 * qty).toFixed(2) }),
      ...extra,
    };
    await client.extraction.create({
      data: {
        documentId: row.id,
        version: 1,
        source: 'LLM',
        data,
        fieldConfidence: {},
      },
    });
    return row;
  }
  const latest = (po: string) =>
    client.matchRun.findFirstOrThrow({
      where: { set: { poNumber: po } },
      orderBy: { version: 'desc' },
      include: { exceptions: true, lineMatch: true },
    });

  it('a short delivery clears by itself when the second truck arrives; an old decision never covers a new amount', async () => {
    const po = 'HP-PO-700001';
    await save('PO', po, 10);
    const first = await save('RR', po, 6);
    const bill = await save('INVOICE', po, 12, { date: '2026-03-04' });
    await matchPurchaseOrder(client, po, { graceDays: 0 });
    const before = await latest(po);
    expect(before.exceptions.map((e) => [e.type, e.amount.toFixed(2)])).toEqual([
      ['SHORT_SHIP', '48.00'],
    ]);
    await client.exception.update({
      where: { id: before.exceptions[0]!.id },
      data: { status: 'APPROVED' },
    });

    const second = await save('RR', po, 4, { date: '2026-03-06' });
    await matchPurchaseOrder(client, po, { graceDays: 0 });
    const after = await latest(po);
    expect(after.exceptions.map((e) => [e.type, e.amount.toFixed(2), e.status])).toEqual([
      ['QTY_BILLED_NOT_RECEIVED', '16.00', 'OPEN'],
    ]);
    expect(after.lineMatch[0]).toMatchObject({
      rrLineKeys: [`${first.id}:1`, `${second.id}:1`],
      invLineKeys: [`${bill.id}:1`],
    });
  });

  it('a repeat order with the same total is not a duplicate, in either matching order', async () => {
    const [a, b] = ['HP-PO-700001', 'HP-PO-700444'];
    for (const [po, date] of [
      [a, '2026-03-04'],
      [b, '2026-03-18'],
    ] as const) {
      await save('PO', po, 10);
      await save('RR', po, 10);
      await save('INVOICE', po, 10, { date });
    }
    const asked: unknown[] = [];
    for (const po of [a, b]) {
      const outcomes = await matchPurchaseOrder(client, po, {
        graceDays: 0,
        fuzzy: (left) => {
          asked.push(left);
          return [];
        },
      });
      expect(outcomes.map((o) => o.poNumber)).toEqual([po]); // only the order asked about
      expect((await latest(po)).exceptions).toEqual([]);
    }
    expect(asked).toEqual([]);
  });

  it('without its own delivery, the second invoice is still a duplicate', async () => {
    const [a, b] = ['HP-PO-700001', 'HP-PO-700444'];
    await save('PO', a, 10);
    await save('RR', a, 10);
    await save('INVOICE', a, 10, { date: '2026-03-04' });
    await save('PO', b, 10);
    await save('INVOICE', b, 10, { date: '2026-03-18' });
    await matchPurchaseOrder(client, b, { graceDays: 0 });
    expect((await latest(b)).exceptions.map((e) => e.type).sort()).toContain('DUPLICATE_INVOICE');
  });
});
