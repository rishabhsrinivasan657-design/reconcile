import { buildSetsInMemory, CHALLENGE_RATES } from '@reconcile/generator';
import type { ScorableSet } from './load.ts';

/** The large test (M8 AC-1, AC-2): always the same 600 sets, built in memory from this seed. */
export const LARGE = { subset: 'large', seed: 2026, sets: 600 } as const;

export const largeSets = (): ScorableSet[] =>
  buildSetsInMemory(CHALLENGE_RATES, LARGE.seed, LARGE.sets);
