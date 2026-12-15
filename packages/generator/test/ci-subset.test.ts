import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { GroundTruth, PlantedErrorType, SituationType } from '@reconcile/core';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_FAMILIES } from '../src/catalog/index.ts';

const evalsDir = path.resolve(import.meta.dirname, '../../../evals');
const subsetFile = path.join(evalsDir, 'ci-subset.json');

describe.skipIf(!fs.existsSync(subsetFile))('committed CI golden subset (AC-17)', () => {
  const { setIds } = JSON.parse(fs.readFileSync(subsetFile, 'utf8')) as { setIds: string[] };
  const truths = setIds.map((id) =>
    GroundTruth.parse(
      JSON.parse(
        fs.readFileSync(path.join(evalsDir, 'golden-ci', id, 'ground_truth.json'), 'utf8'),
      ),
    ),
  );

  it('has 40 sets, each with its files on disk', () => {
    expect(setIds).toHaveLength(40);
    for (const t of truths) {
      for (const d of t.documents) {
        expect(fs.existsSync(path.join(evalsDir, 'golden-ci', t.setId, d.file)), d.file).toBe(true);
      }
    }
  });

  it('covers every planted error type twice and every template once, plus PDF and PNG', () => {
    const planted = truths.flatMap((t) => t.planted.map((p) => p.type));
    for (const type of PlantedErrorType.options) {
      expect(planted.filter((p) => p === type).length, type).toBeGreaterThanOrEqual(2);
    }
    const docs = truths.flatMap((t) => t.documents);
    for (const f of TEMPLATE_FAMILIES)
      expect(
        docs.some((d) => d.template === f),
        f,
      ).toBe(true);
    expect(docs.some((d) => d.format === 'png')).toBe(true);
    expect(docs.some((d) => d.format === 'pdf')).toBe(true);
    expect(truths.some((t) => t.planted.length === 0)).toBe(true);
  });

  it('expects at least 50 problems and has every situation twice (M8 AC-3, AC-9)', () => {
    expect(truths.flatMap((t) => t.exceptions).length).toBeGreaterThanOrEqual(50);
    const planted = truths.flatMap((t) => t.planted);
    for (const type of SituationType.options)
      expect(planted.filter((p) => p.type === type).length, type).toBeGreaterThanOrEqual(2);
    for (const harmless of ['equal_halves', 'uneven', 'complete', 'invoice', 'same_total'])
      expect(
        planted.some((p) => p.details.variant === harmless),
        harmless,
      ).toBe(true);
    // A repeat order is only a fair question next to the order it repeats.
    for (const p of planted.filter((x) => x.type === 'repeat_order'))
      expect(setIds).toContain(p.details.repeatOf);
  });

  it('the original 60 documents never change, or their saved AI answers are lost (M8)', () => {
    const files = truths
      .filter((t) => Number(t.setId.slice(1)) <= 200)
      .flatMap((t) => t.documents.map((d) => `${t.setId}/${d.file}`))
      .sort();
    expect(files).toHaveLength(60);
    const hash = createHash('sha256');
    for (const f of files) hash.update(fs.readFileSync(path.join(evalsDir, 'golden-ci', f)));
    expect(hash.digest('hex')).toBe(
      'ec89b2cfdf68d2a4142e47f0024fc26ee3d638cbc549a8cd02c2451ac73e80f9',
    );
  });
});
