import { ExceptionType, SituationType } from '@reconcile/core';
import { describe, expect, it } from 'vitest';
import { LARGE, largeSets } from './large.ts';

/** The large test must stay large: a later change can't quietly make it easier (M8 AC-1, AC-9). */
describe('the large test', () => {
  const sets = largeSets();
  const problems = sets.flatMap((s) => s.truth.exceptions);
  const planted = sets.flatMap((s) => s.truth.planted);

  it('has at least 500 sets and 750 expected problems, 50 of each type', () => {
    expect(sets).toHaveLength(LARGE.sets);
    expect(sets.length).toBeGreaterThanOrEqual(500);
    expect(problems.length).toBeGreaterThanOrEqual(750);
    for (const type of ExceptionType.options)
      expect(problems.filter((p) => p.type === type).length, type).toBeGreaterThanOrEqual(50);
  });

  it('has at least 30 sets of each situation, harmless versions included', () => {
    const count = (f: (p: (typeof planted)[number]) => boolean) => planted.filter(f).length;
    for (const type of SituationType.options)
      expect(
        count((p) => p.type === type),
        type,
      ).toBeGreaterThanOrEqual(30);
    for (const harmless of ['equal_halves', 'uneven', 'complete', 'invoice', 'delivery'])
      expect(
        count((p) => p.details.variant === harmless),
        harmless,
      ).toBeGreaterThanOrEqual(5);
  });

  it('keeps some sets completely clean', () => {
    const clean = sets.filter((s) => s.truth.planted.length === 0);
    expect(clean.length).toBeGreaterThanOrEqual(30);
  });
});
