import { SituationType, type SituationType as Situation } from '@reconcile/core';
import { describe, expect, it } from 'vitest';
import { buildSet } from '../src/build-set.ts';
import { buildCatalog } from '../src/catalog/index.ts';
import { CHALLENGE_RATES, resolveRates } from '../src/config.ts';
import { buildSetsInMemory } from '../src/extracted.ts';
import { generateSet } from '../src/generate.ts';
import { fromTruthDocument, PlantedErrorType } from '@reconcile/core';
import type { SetSpec } from '../src/model.ts';
import { expectedExceptions } from '../src/truth.ts';

const catalog = buildCatalog();
const none = Object.fromEntries(PlantedErrorType.options.map((t) => [t, 0]));
/** Sets with one situation each and no other errors. */
const only = (type: Situation, n = 60) => {
  const rates = resolveRates({ cleanSetRate: 0, errors: none, situations: { [type]: 1 } });
  return Array.from({ length: n }, (_, i) => buildSet(catalog, rates, 42, i));
};
const planted = (set: SetSpec) => set.planted[0]!;
const types = (set: SetSpec) => expectedExceptions(set).map((e) => e.type);
const docsOf = (set: SetSpec, type: string) => set.docs.filter((d) => d.type === type);
const units = (set: SetSpec, type: string) =>
  docsOf(set, type)
    .flatMap((d) => d.lines)
    .reduce((n, l) => n + l.qty, 0);

describe('situations (M8 AC-9)', () => {
  it('are off by default', () => {
    const sets = Array.from({ length: 100 }, (_, i) => buildSet(catalog, resolveRates(), 42, i));
    for (const s of sets)
      for (const p of s.planted) expect(SituationType.options).not.toContain(p.type);
  });

  it('split_invoice: harmless versions add up to the order; overbilled ones do not', () => {
    const sets = only('split_invoice');
    for (const set of sets) {
      const [a, b] = docsOf(set, 'INVOICE');
      expect(a!.docNumber).not.toBe(b!.docNumber);
      expect(b!.date > a!.date).toBe(true);
      if (planted(set).details.variant === 'overbilled') {
        expect(types(set)).toContain('QTY_BILLED_NOT_RECEIVED');
      } else {
        expect(types(set)).toEqual([]);
        expect(units(set, 'INVOICE')).toBe(units(set, 'PO'));
      }
      if (planted(set).details.variant === 'equal_halves') expect(a!.total).toBe(b!.total);
    }
    expect(new Set(sets.map((s) => planted(s).details.variant)).size).toBe(3);
  });

  it('split_delivery: complete versions raise nothing; short ones are short', () => {
    for (const set of only('split_delivery')) {
      expect(docsOf(set, 'RR')).toHaveLength(2);
      const short = planted(set).details.variant === 'short';
      expect(types(set)).toEqual(short ? ['SHORT_SHIP'] : []);
    }
  });

  it('repeated_line: one more line than items; only the overbilled version is a problem', () => {
    for (const set of only('repeated_line')) {
      const items = docsOf(set, 'PO')[0]!.lines.length;
      const on = planted(set).details.variant === 'delivery' ? 'RR' : 'INVOICE';
      expect(docsOf(set, on)[0]!.lines).toHaveLength(items + 1);
      const over = planted(set).details.variant === 'overbilled';
      expect(types(set)).toEqual(over ? ['QTY_BILLED_NOT_RECEIVED'] : []);
    }
  });

  it('repeat_order: same goods and total as the order before it, and no problem', () => {
    const sets = only('repeat_order', 4);
    const invoice = (s: SetSpec) => docsOf(s, 'INVOICE')[0]!;
    for (const [i, set] of sets.entries()) {
      expect(expectedExceptions(set)).toEqual([]);
      if (i === 0) continue;
      expect(planted(set).details.repeatOf).toBe(sets[i - 1]!.setId);
      expect(invoice(set).total).toBe(invoice(sets[0]!).total);
      expect(invoice(set).docNumber).not.toBe(invoice(sets[i - 1]!).docNumber);
      expect(set.poNumber).not.toBe(sets[i - 1]!.poNumber);
      expect(invoice(set).date > invoice(sets[i - 1]!).date).toBe(true);
    }
  });

  it('resent_new_number: the same bill again under another number is a duplicate', () => {
    for (const set of only('resent_new_number')) {
      const [a, b] = docsOf(set, 'INVOICE');
      expect(a!.total).toBe(b!.total);
      expect(a!.docNumber).not.toBe(b!.docNumber);
      expect(types(set)).toEqual(['DUPLICATE_INVOICE']);
    }
  });

  it('two_problems: a quantity problem and a price problem on the same line', () => {
    for (const set of only('two_problems')) {
      const found = expectedExceptions(set);
      expect(found).toHaveLength(2);
      expect(found[1]!.type).toBe('PRICE_VARIANCE');
      expect(found[0]!.lineKeys).toEqual(found[1]!.lineKeys);
    }
  });
});

describe('sets built in memory (M8 AC-2)', () => {
  it('hold exactly what the drawn documents say', async () => {
    const memory = buildSetsInMemory(CHALLENGE_RATES, 2026, 12);
    for (const [i, set] of memory.entries()) {
      const { truth } = await generateSet(catalog, CHALLENGE_RATES, 2026, i);
      expect(set.docs).toEqual(
        truth.documents.map((d) => fromTruthDocument(d, `${truth.setId}/${d.role}`)),
      );
      expect(set.truth.exceptions).toEqual(truth.exceptions);
      expect(set.truth.lineMatches).toEqual(truth.lineMatches);
    }
  }, 60_000);
});
