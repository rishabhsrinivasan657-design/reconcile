import Link from 'next/link';
import type { ComparisonRow, Line } from '@/lib/api';
import { difference, money, qtyTotal, unitPrice } from '@/lib/format';
import s from './problems.module.css';

const SIDES = [
  ['po', 'Purchase order'],
  ['rr', 'Receiving report'],
  ['invoice', 'Invoice'],
] as const;
type Side = (typeof SIDES)[number][0];

/**
 * The involved lines from the PO, the deliveries, and the invoices next to each other, with the
 * values that differ emphasized and the difference written underneath (M5 AC-5). Several
 * deliveries or invoice lines are listed one by one, then added up (M8 AC-10).
 */
export function Comparison({ rows }: { rows: ComparisonRow[] }) {
  return (
    <div className={s.compareWrap}>
      {rows.map((row, i) => (
        <div className={s.compare} key={i} role="group" aria-label={`Line comparison ${i + 1}`}>
          {SIDES.map(([side, title]) => (
            <Column
              key={side}
              title={title}
              lines={side === 'po' ? (row.po ? [row.po] : []) : row[side]}
              side={side}
              po={row.po}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

const QTY = { po: 'Ordered', rr: 'Received', invoice: 'Billed' } as const;

function Column({
  title,
  lines,
  side,
  po,
}: {
  title: string;
  lines: Line[];
  side: Side;
  po: Line | null;
}) {
  const [first] = lines;
  if (!first)
    return (
      <div className={s.col}>
        <h3>{title}</h3>
        <span className={s.none}>
          {side === 'po' ? 'Not on the PO' : side === 'rr' ? 'Not received' : 'Not billed'}
        </span>
      </div>
    );
  const several = lines.length > 1;
  const total = qtyTotal(lines);
  const qtyDiff = side !== 'po' && po !== null && total !== po.qty;
  return (
    <div className={s.col}>
      <h3>
        {title} · {several ? `${lines.length} lines` : `line ${first.lineNo}`}
      </h3>
      {lines.map((line) => (
        <LineFacts key={`${line.docId}:${line.lineNo}`} line={line} {...{ side, po, several }} />
      ))}
      <div className={`${s.kv} ${qtyDiff ? s.diff : ''}`}>
        <span>{several ? `${QTY[side]} in total` : QTY[side]}</span>
        <span>
          {total} {first.uom}
        </span>
      </div>
      {qtyDiff && (
        <span className={s.diffNote}>
          {total - po!.qty > 0 ? '+' : '−'}
          {Math.abs(total - po!.qty)} {first.uom} vs the PO
        </span>
      )}
    </div>
  );
}

function LineFacts({
  line,
  side,
  po,
  several,
}: {
  line: Line;
  side: Side;
  po: Line | null;
  several: boolean;
}) {
  const priceDiff =
    side === 'invoice' &&
    po?.unitPrice &&
    line.unitPrice &&
    Number(line.unitPrice) !== Number(po.unitPrice);
  return (
    <>
      {several && (
        <Link className="link-btn mono" href={`/documents/${line.docId}`}>
          {line.docNumber ?? 'Document'}, line {line.lineNo}
        </Link>
      )}
      <span className="mono">{line.sku ?? 'No SKU'}</span>
      <div className={s.kv}>
        <span>Item</span>
        <span>{line.description}</span>
      </div>
      {several && (
        <div className={s.kv}>
          <span>{QTY[side]}</span>
          <span>
            {line.qty} {line.uom}
          </span>
        </div>
      )}
      {side !== 'rr' && (
        <div className={`${s.kv} ${priceDiff ? s.diff : ''}`}>
          <span>Unit price</span>
          <span>{unitPrice(line.unitPrice)}</span>
        </div>
      )}
      {side !== 'rr' && line.lineTotal && (
        <div className={s.kv}>
          <span>Line total</span>
          <span>{money(line.lineTotal)}</span>
        </div>
      )}
      {priceDiff && (
        <span className={s.diffNote}>
          {difference(po!.unitPrice!, line.unitPrice!)} / {line.uom.toLowerCase()} vs the PO
        </span>
      )}
    </>
  );
}
