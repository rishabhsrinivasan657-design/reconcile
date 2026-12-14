import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Comparison } from '../src/app/problems/Comparison';
import type { Line } from '../src/lib/api';

const line = (over: Partial<Line>): Line => ({
  docId: 'd',
  docNumber: 'X',
  lineNo: 3,
  sku: 'SP-ALB-12',
  description: 'Crunchy Almond Butter, 12 oz',
  qty: 120,
  uom: 'CS',
  unitPrice: '48.20',
  lineTotal: '5784.00',
  ...over,
});

describe('side-by-side lines (M5 AC-5)', () => {
  it('emphasizes the price that differs and writes the difference', () => {
    render(
      <Comparison
        rows={[
          {
            po: line({}),
            rr: [line({ unitPrice: null, lineTotal: null })],
            invoice: [line({ sku: null, unitPrice: '52.10', lineTotal: '6252.00', lineNo: 2 })],
            method: 'FUZZY_LLM',
            reason: 'AI: same product',
          },
        ]}
      />,
    );
    expect(screen.getByText('+$3.90 / cs vs the PO')).toBeTruthy();
    expect(screen.getByText('No SKU')).toBeTruthy();
  });
  it('shows a quantity gap and a missing side in words', () => {
    render(
      <Comparison
        rows={[{ po: line({}), rr: [line({ qty: 114 })], invoice: [], method: null, reason: null }]}
      />,
    );
    expect(screen.getByText('−6 CS vs the PO')).toBeTruthy();
    expect(screen.getByText('Not billed')).toBeTruthy();
  });
  it('lists several deliveries with links, and compares their total with the PO (M8 AC-10)', () => {
    render(
      <Comparison
        rows={[
          {
            po: line({}),
            rr: [
              line({ docId: 'r1', docNumber: 'RCV-1', qty: 70 }),
              line({ docId: 'r2', docNumber: 'RCV-2', qty: 50, lineNo: 1 }),
            ],
            invoice: [line({ docId: 'i1' }), line({ docId: 'i2', qty: 8 })],
            method: 'SKU',
            reason: null,
          },
        ]}
      />,
    );
    expect(screen.getByText('Received in total').nextElementSibling?.textContent).toBe('120 CS');
    expect(screen.getByText('RCV-2, line 1').getAttribute('href')).toBe('/documents/r2');
    expect(screen.getByText('+8 CS vs the PO')).toBeTruthy();
    expect(screen.getAllByText(/vs the PO/)).toHaveLength(1);
  });
});
