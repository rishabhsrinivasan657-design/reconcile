import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { hasTestDb, testClient } from './helpers.ts';

const file = path.resolve(
  import.meta.dirname,
  '../prisma/migrations/20261214230000_m8_line_match_lists/migration.sql',
);

describe.skipIf(!hasTestDb)('line match lists migration (M8)', () => {
  const db = hasTestDb ? testClient() : undefined!;
  afterAll(() => db?.$disconnect());

  it('keeps every existing match when the single columns become lists', async () => {
    const statements = fs
      .readFileSync(file, 'utf8')
      .replace(/^--.*$/gm, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      // A temporary table hides the real one, so this runs the real SQL on old-shaped data.
      .map((s) => s.replaceAll('"LineMatch"', 'pg_temp."LineMatch"'));
    const rows = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'CREATE TEMP TABLE "LineMatch" (id TEXT, "poLineKey" TEXT, "rrLineKey" TEXT, "invLineKey" TEXT) ON COMMIT DROP',
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO pg_temp."LineMatch" VALUES ('a','p:1','r:2','i:3'), ('b','p:2','r:1',NULL), ('c',NULL,NULL,'i:9')`,
      );
      for (const s of statements) await tx.$executeRawUnsafe(s);
      return tx.$queryRawUnsafe('SELECT * FROM pg_temp."LineMatch" ORDER BY id');
    });
    expect(rows).toEqual([
      { id: 'a', poLineKey: 'p:1', rrLineKeys: ['r:2'], invLineKeys: ['i:3'] },
      { id: 'b', poLineKey: 'p:2', rrLineKeys: ['r:1'], invLineKeys: [] },
      { id: 'c', poLineKey: null, rrLineKeys: [], invLineKeys: ['i:9'] },
    ]);
  });
});
