import { PlantedErrorType, SituationType } from '@reconcile/core';
import { z } from 'zod';

/**
 * Per-set probability of planting each error type (M1 AC-12). A set that isn't clean gets at
 * least one error. Line-level errors each take a distinct line.
 */
export const Rates = z
  .object({
    cleanSetRate: z.number().min(0).max(1),
    scanRate: z.number().min(0).max(1),
    errors: z.record(PlantedErrorType, z.number().min(0).max(1)),
    /** Share of sets built around each situation (M8 AC-9). A set has at most one. */
    situations: z.record(SituationType, z.number().min(0).max(1)),
  })
  .strict();
export type Rates = z.infer<typeof Rates>;

export const DEFAULT_RATES: Rates = {
  cleanSetRate: 0.3,
  scanRate: 0.2,
  errors: {
    short_ship_billed_full: 0.18,
    short_ship_billed_correctly: 0.1,
    over_ship: 0.08,
    billed_not_received: 0.1,
    price_change: 0.2,
    description_typo: 0.3,
    sku_omitted: 0.12,
    extra_invoice_line: 0.08,
    missing_document: 0.08,
    duplicate_invoice: 0.08,
    price_noise: 0.15,
    vendor_name: 0.15,
  },
  // Off by default: the original golden sets must stay byte-identical (their AI answers are saved).
  situations: {
    split_invoice: 0,
    split_delivery: 0,
    repeated_line: 0,
    repeat_order: 0,
    resent_new_number: 0,
    two_problems: 0,
  },
};

/** The tougher mix (M8): more errors per set, and about half the sets built around a situation. */
export const CHALLENGE_RATES: Rates = {
  cleanSetRate: 0.1,
  scanRate: 0.2,
  errors: {
    short_ship_billed_full: 0.3,
    short_ship_billed_correctly: 0.2,
    over_ship: 0.25,
    billed_not_received: 0.25,
    price_change: 0.35,
    description_typo: 0.35,
    sku_omitted: 0.3,
    extra_invoice_line: 0.25,
    missing_document: 0.3,
    duplicate_invoice: 0.25,
    price_noise: 0.3,
    vendor_name: 0.3,
  },
  situations: {
    split_invoice: 0.11,
    split_delivery: 0.09,
    repeated_line: 0.09,
    repeat_order: 0.08,
    resent_new_number: 0.08,
    two_problems: 0.09,
  },
};

/** Merge a partial override (from a --config file or CLI flags) onto the defaults. */
export function resolveRates(override: unknown = {}): Rates {
  const partial = z
    .object({
      cleanSetRate: z.number().optional(),
      scanRate: z.number().optional(),
      errors: z.partialRecord(PlantedErrorType, z.number()).optional(),
      situations: z.partialRecord(SituationType, z.number()).optional(),
    })
    .strict()
    .parse(override);
  return Rates.parse({
    cleanSetRate: partial.cleanSetRate ?? DEFAULT_RATES.cleanSetRate,
    scanRate: partial.scanRate ?? DEFAULT_RATES.scanRate,
    errors: { ...DEFAULT_RATES.errors, ...partial.errors },
    situations: { ...DEFAULT_RATES.situations, ...partial.situations },
  });
}

/** Line-level errors change a single line's qty, price, SKU, or description. */
export const LINE_ERRORS = [
  'short_ship_billed_full',
  'short_ship_billed_correctly',
  'over_ship',
  'billed_not_received',
  'price_change',
  'description_typo',
  'sku_omitted',
  'price_noise',
  'vendor_name',
] as const satisfies readonly PlantedErrorType[];

/** These only show up when all three documents can be matched, so a missing document skips them. */
export const NEEDS_COMPLETE_SET = new Set<PlantedErrorType>([
  'short_ship_billed_full',
  'short_ship_billed_correctly',
  'over_ship',
  'billed_not_received',
  'price_change',
  'extra_invoice_line',
  'duplicate_invoice',
]);
