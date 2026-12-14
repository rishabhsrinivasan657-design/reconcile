import { ExtractedDocument, type GroundTruth } from '@reconcile/core';
import { buildSet } from './build-set.ts';
import { buildCatalog } from './catalog/index.ts';
import type { Rates } from './config.ts';
import type { DocSpec } from './model.ts';
import { expectedExceptions, expectedLineMatches } from './truth.ts';

/** The document's values as a perfect reader would return them, without drawing it. */
export function extractedFrom(doc: DocSpec, id: string): ExtractedDocument {
  return ExtractedDocument.parse({
    id,
    type: doc.type,
    vendorName: doc.vendorName,
    docNumber: doc.docNumber,
    poNumber: doc.poNumber,
    date: doc.date,
    dueDate: doc.dueDate,
    lines: doc.lines,
    subtotal: doc.subtotal,
    tax: doc.tax,
    shipping: doc.shipping,
    total: doc.total,
  });
}

/** Document sets and their right answers, built in memory: no PDFs, no files (M8 AC-2). */
export function buildSetsInMemory(rates: Rates, seed: number, count: number) {
  const catalog = buildCatalog();
  return Array.from({ length: count }, (_, i) => {
    const spec = buildSet(catalog, rates, seed, i);
    const truth: Pick<
      GroundTruth,
      'setId' | 'poNumber' | 'lineMatches' | 'exceptions' | 'planted'
    > = {
      setId: spec.setId,
      poNumber: spec.poNumber,
      lineMatches: expectedLineMatches(spec),
      exceptions: expectedExceptions(spec),
      planted: spec.planted,
    };
    return { truth, docs: spec.docs.map((d) => extractedFrom(d, `${spec.setId}/${d.role}`)) };
  });
}
