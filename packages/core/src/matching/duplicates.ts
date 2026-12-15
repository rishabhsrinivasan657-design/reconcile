import type { ExtractedDocument } from '../schemas/extracted.ts';
import { daysBetween, normalizeDocNumber, normalizeVendor } from './normalize.ts';

/** Earliest first; ties broken by id, so the order never depends on upload order. */
export const byDate = (a: ExtractedDocument, b: ExtractedDocument) =>
  a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

/**
 * Split invoices into originals and duplicates (M2 AC-6, M8 AC-7). An invoice repeats an earlier
 * one from the same vendor when it has the same invoice number. Having only the same total within
 * `windowDays` is a hint, not proof: `isResend` decides those. Earliest date wins. Works across
 * orders too.
 */
export async function findDuplicates(
  invoices: readonly ExtractedDocument[],
  windowDays: number,
  isResend: (
    invoice: ExtractedDocument,
    original: ExtractedDocument,
    earlier: readonly ExtractedDocument[],
  ) => Promise<boolean>,
): Promise<Map<string, ExtractedDocument>> {
  const originals: ExtractedDocument[] = [];
  const duplicateOf = new Map<string, ExtractedDocument>();
  for (const inv of [...invoices].sort(byDate)) {
    const vendor = normalizeVendor(inv.vendorName);
    const number = normalizeDocNumber(inv.docNumber);
    const sameVendor = originals.filter((o) => normalizeVendor(o.vendorName) === vendor);
    let original = sameVendor.find((o) => normalizeDocNumber(o.docNumber) === number);
    if (!original) {
      for (const o of sameVendor) {
        const sameTotal = o.total !== undefined && o.total === inv.total;
        if (!sameTotal || daysBetween(o.date, inv.date) > windowDays) continue;
        if (await isResend(inv, o, originals)) {
          original = o;
          break;
        }
      }
    }
    if (original) duplicateOf.set(inv.id, original);
    else originals.push(inv);
  }
  return duplicateOf;
}

/** The same receiving report twice would double the stock received: keep the first (M8 AC-5). */
export function splitReceipts(reports: readonly ExtractedDocument[]): {
  receipts: ExtractedDocument[];
  repeats: ExtractedDocument[];
} {
  const receipts: ExtractedDocument[] = [];
  const repeats: ExtractedDocument[] = [];
  for (const r of [...reports].sort(byDate)) {
    const number = normalizeDocNumber(r.docNumber);
    const seen = receipts.some((x) => normalizeDocNumber(x.docNumber) === number);
    (seen ? repeats : receipts).push(r);
  }
  return { receipts, repeats };
}
