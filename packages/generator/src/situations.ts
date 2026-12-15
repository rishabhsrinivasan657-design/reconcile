import { SituationType } from '@reconcile/core';
import type { Rates } from './config.ts';
import { Rng } from './rng.ts';

/** Which version of a situation a set got. Harmless versions must raise no problem of their own. */
export type Situation =
  | { type: 'split_invoice'; variant: 'equal_halves' | 'uneven' | 'overbilled' }
  | { type: 'split_delivery'; variant: 'complete' | 'short' }
  | { type: 'repeated_line'; variant: 'invoice' | 'delivery' | 'overbilled' }
  | { type: 'repeat_order'; variant: 'same_total' }
  | { type: 'resent_new_number'; variant: 'resent' }
  | {
      type: 'two_problems';
      variant: 'short_and_price' | 'over_and_price' | 'overbilled_and_price';
    };

const VARIANTS = {
  split_invoice: ['equal_halves', 'uneven', 'overbilled', 'overbilled'],
  split_delivery: ['complete', 'short'],
  repeated_line: ['invoice', 'delivery', 'overbilled', 'overbilled'],
  repeat_order: ['same_total'],
  resent_new_number: ['resent'],
  two_problems: ['short_and_price', 'over_and_price', 'overbilled_and_price'],
} as const satisfies Record<SituationType, readonly string[]>;

/**
 * The situation planted in set `index`, if any. It has its own random stream, so turning
 * situations on or off never shifts the numbers behind anything else in the set.
 */
export function situationOf(rates: Rates, seed: number, index: number): Situation | undefined {
  const rng = new Rng(seed).fork(`situation:${index}`);
  let roll = rng.float();
  for (const type of SituationType.options) {
    roll -= rates.situations[type];
    if (roll >= 0) continue;
    if (type === 'repeat_order' && index === 0) return undefined; // nothing before it to repeat
    return { type, variant: rng.pick<string>(VARIANTS[type]) } as Situation;
  }
  return undefined;
}

/** A repeat order copies the set before it (which may itself be a repeat): find the original. */
export function originalOf(rates: Rates, seed: number, index: number): number {
  let i = index;
  while (situationOf(rates, seed, i)?.type === 'repeat_order') i--;
  return i;
}
