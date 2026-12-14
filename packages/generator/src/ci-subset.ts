import { PlantedErrorType, SituationType, type GroundTruth } from '@reconcile/core';
import { TEMPLATE_FAMILIES } from './catalog/index.ts';

/** The original sets (M1), then the tougher ones added in M8. */
export const CI_SUBSET_SIZE = 20;
export const CI_CHALLENGE_SIZE = 20;

/** Coverage goals for the committed CI subset (M1 AC-17). */
function needsOf(t: GroundTruth): string[] {
  return [
    ...t.planted.map((p) => `error:${p.type}`),
    ...t.planted.map((p) => `variant:${p.type}/${p.details.variant}`),
    ...t.exceptions.map((e) => `exception:${e.type}`),
    ...t.documents.map((d) => `template:${d.template}`),
    ...t.documents.map((d) => `format:${d.format}`),
    ...(t.documents.some((d) => d.pages > 1) ? ['multipage'] : []),
  ];
}

type Goals = ReadonlyMap<string, number>;

/** Goals for the M1 sets. Changing these would change which of the original sets are chosen. */
export function originalGoals(): Goals {
  const goal = new Map<string, number>();
  for (const type of PlantedErrorType.options) goal.set(`error:${type}`, 2);
  for (const family of TEMPLATE_FAMILIES) goal.set(`template:${family}`, 1);
  goal.set('format:pdf', 1);
  goal.set('format:png', 1);
  goal.set('multipage', 1);
  return goal;
}

/** Goals for the M8 sets: every situation twice, every version of it, and enough problems (AC-3). */
export function challengeGoals(): Goals {
  const goal = new Map<string, number>();
  for (const type of SituationType.options) goal.set(`error:${type}`, 2);
  for (const v of [
    'split_invoice/equal_halves',
    'split_invoice/uneven',
    'split_invoice/overbilled',
    'split_delivery/complete',
    'split_delivery/short',
    'repeated_line/invoice',
    'repeated_line/delivery',
    'repeated_line/overbilled',
  ])
    goal.set(`variant:${v}`, 1);
  for (const type of ['SHORT_SHIP', 'PRICE_VARIANCE', 'QTY_BILLED_NOT_RECEIVED'])
    goal.set(`exception:${type}`, 7);
  for (const type of ['OVER_SHIP', 'DUPLICATE_INVOICE', 'UNMATCHED_LINE'])
    goal.set(`exception:${type}`, 4);
  goal.set('exception:MISSING_DOCUMENT', 2);
  return goal;
}

/**
 * Deterministic greedy pick: repeatedly take the set that covers the most unmet goals, then
 * top up with clean sets so precision (no false alarms) is tested too.
 */
export function selectCiSubset(
  truths: readonly GroundTruth[],
  size = CI_SUBSET_SIZE,
  goals: Goals = originalGoals(),
): string[] {
  const remaining = new Map(goals);
  const chosen: string[] = [];
  const pool = [...truths];

  const gain = (t: GroundTruth) => {
    const counts = new Map<string, number>();
    for (const n of needsOf(t)) counts.set(n, (counts.get(n) ?? 0) + 1);
    let g = 0;
    for (const [n, c] of counts) g += Math.min(c, remaining.get(n) ?? 0);
    return g;
  };

  while (chosen.length < size) {
    let best: GroundTruth | undefined;
    let bestGain = 0;
    for (const t of pool) {
      const g = gain(t);
      if (g > bestGain) [best, bestGain] = [t, g];
    }
    if (!best) break;
    const take = (t: GroundTruth) => {
      chosen.push(t.setId);
      pool.splice(pool.indexOf(t), 1);
      for (const n of needsOf(t)) {
        const left = remaining.get(n);
        if (left) remaining.set(n, left - 1);
      }
      // A repeat order only means something next to the order it repeats.
      const original = t.planted.find((p) => p.type === 'repeat_order')?.details.repeatOf;
      const partner = pool.find((x) => x.setId === original);
      if (partner) take(partner);
    };
    take(best);
  }

  const clean = pool.filter((t) => t.planted.length === 0);
  for (const t of [...clean, ...pool.filter((t) => t.planted.length > 0)]) {
    if (chosen.length >= size) break;
    if (!chosen.includes(t.setId)) chosen.push(t.setId);
  }
  return chosen.sort();
}

/** Goals that the chosen subset still misses (empty when coverage is complete). */
export function uncovered(
  truths: readonly GroundTruth[],
  ids: readonly string[],
  goals: Goals = originalGoals(),
): string[] {
  const remaining = new Map(goals);
  for (const t of truths.filter((x) => ids.includes(x.setId))) {
    for (const n of needsOf(t)) {
      const left = remaining.get(n);
      if (left) remaining.set(n, left - 1);
    }
  }
  return [...remaining]
    .filter(([, left]) => left > 0)
    .map(([n, left]) => `${n} (short by ${left})`);
}
