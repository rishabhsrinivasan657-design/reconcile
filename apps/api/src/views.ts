import { ExtractedDocument } from '@reconcile/core';
import type { Document, LineMatch, Prisma, PrismaClient } from '@reconcile/db';
import type { z } from 'zod';
import type { ExceptionStatus, ExceptionType, ExceptionView, Line } from './schemas.ts';

export class NotFound extends Error {}

export const problem = (status: number, title: string, detail?: string) => ({
  type: `https://httpstatuses.io/${status}`,
  title,
  status,
  ...(detail ? { detail } : {}),
});

const exceptionInclude = {
  actions: { include: { user: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ExceptionInclude;
type ExceptionRow = Prisma.ExceptionGetPayload<{ include: typeof exceptionInclude }>;

/** Each set with its latest match run (older runs are history, not current problems). */
export const setsWithLatestRun = (db: PrismaClient, where: Prisma.DocumentSetWhereInput = {}) =>
  db.documentSet.findMany({
    where,
    orderBy: { poNumber: 'asc' },
    include: {
      vendor: true,
      documents: true,
      matchRuns: {
        orderBy: { version: 'desc' },
        take: 1,
        include: { exceptions: { include: exceptionInclude }, lineMatch: true },
      },
    },
  });

export { exceptionInclude };

export function exceptionView(
  e: ExceptionRow,
  ctx: { poNumber: string; version: number; vendorName: string | null },
): z.infer<typeof ExceptionView> {
  const last = e.actions.at(-1);
  return {
    id: e.id,
    poNumber: ctx.poNumber,
    vendorName: ctx.vendorName,
    type: e.type as z.infer<typeof ExceptionType>,
    status: e.status as z.infer<typeof ExceptionStatus>,
    informational: e.informational,
    amount: e.amount.toFixed(2),
    explanation: e.explanation,
    lines: e.lineKeys as string[],
    documentIds: e.documentIds as string[],
    carriedOverFromId: e.carriedOverFromId,
    matchRunVersion: ctx.version,
    decision: last
      ? {
          action: last.action,
          note: last.note,
          by: last.user.name,
          at: last.createdAt.toISOString(),
        }
      : null,
  };
}

/** Every line key of a line match: the PO line, all deliveries, and all invoice lines. */
export const lineKeysOf = (m: Pick<LineMatch, 'poLineKey' | 'rrLineKeys' | 'invLineKeys'>) => [
  ...(m.poLineKey ? [m.poLineKey] : []),
  ...m.rrLineKeys,
  ...m.invLineKeys,
];

export const docIdOf = (lineKey: string) => lineKey.split(':')[0]!;

/** Largest money at risk first; informational ($0 impact) problems last. */
export const byImpact = (a: z.infer<typeof ExceptionView>, b: z.infer<typeof ExceptionView>) =>
  Number(a.informational) - Number(b.informational) ||
  Number(b.amount) - Number(a.amount) ||
  a.poNumber.localeCompare(b.poNumber);

/** Every line of these documents (latest reading), keyed "docId:lineNo" like line matches. */
export async function linesOf(
  db: PrismaClient,
  docs: Pick<Document, 'id' | 'docNumber'>[],
): Promise<Map<string, z.infer<typeof Line>>> {
  const lines = new Map<string, z.infer<typeof Line>>();
  for (const d of docs) {
    const ex = await db.extraction.findFirst({
      where: { documentId: d.id },
      orderBy: { version: 'desc' },
    });
    const parsed = ex ? ExtractedDocument.safeParse(ex.data) : undefined;
    if (!parsed?.success) continue;
    for (const l of parsed.data.lines)
      lines.set(`${d.id}:${l.lineNo}`, {
        docId: d.id,
        docNumber: d.docNumber,
        lineNo: l.lineNo,
        sku: l.sku ?? null,
        description: l.description,
        qty: l.qty,
        uom: l.uom,
        unitPrice: l.unitPrice ?? null,
        lineTotal: l.lineTotal ?? null,
      });
  }
  return lines;
}

/** PO sets grouped into another PO because their number looked misread (set.merged_into). */
export async function groupedInto(
  db: PrismaClient,
  setIds: string[],
): Promise<Map<string, string>> {
  const events = await db.auditEvent.findMany({
    where: { action: 'set.merged_into', entityType: 'DocumentSet', entityId: { in: setIds } },
    orderBy: { id: 'asc' },
  });
  return new Map(
    events.map((e) => [e.entityId, String((e.after as { into?: string } | null)?.into ?? '')]),
  );
}
