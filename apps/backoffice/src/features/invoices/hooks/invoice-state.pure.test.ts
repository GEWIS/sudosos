import type { BaseInvoiceResponse, InvoiceResponse, InvoiceState } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  canCancelInvoice,
  canEditInvoice,
  driftCents,
  isInvoiceOverdue,
  nextStates,
  overdueDays,
} from './invoice-state.pure';

const states = ['CREATED', 'SENT', 'PAID', 'DELETED'] as const;

describe('invoice state rules', () => {
  it('allows editing only while created', () => {
    expect(states.filter(canEditInvoice)).toEqual(['CREATED']);
  });

  it('allows cancelling while created or sent', () => {
    expect(states.filter(canCancelInvoice)).toEqual(['CREATED', 'SENT']);
  });

  it('only moves state forward', () => {
    expect(nextStates('CREATED')).toEqual(['SENT', 'PAID']);
    expect(nextStates('SENT')).toEqual(['PAID']);
    expect(nextStates('PAID')).toEqual([]);
    expect(nextStates('DELETED')).toEqual([]);
  });

  it('measures drift between the invoice total and its entries', () => {
    const invoice = (total: number) =>
      ({
        totalInclVat: { amount: total },
        invoiceEntries: [
          { priceInclVat: { amount: 100 }, amount: 3 },
          { priceInclVat: { amount: 50 }, amount: 1 },
        ],
      }) as InvoiceResponse;
    expect(driftCents(invoice(350))).toBe(0);
    expect(driftCents(invoice(400))).toBe(50);
    expect(driftCents(invoice(300))).toBe(-50);
  });

  it('marks only sent invoices past their 30-day due date as overdue', () => {
    const sample = (state: InvoiceState, date = '2026-03-01T11:00:00.000Z') =>
      ({
        date,
        currentState: { state },
      }) as Pick<BaseInvoiceResponse, 'currentState' | 'date'>;

    expect(isInvoiceOverdue(sample('SENT'), '2026-03-31')).toBe(false);
    expect(isInvoiceOverdue(sample('SENT'), '2026-04-01')).toBe(true);
    expect(isInvoiceOverdue(sample('CREATED'), '2026-04-10')).toBe(false);
    expect(isInvoiceOverdue(sample('PAID'), '2026-04-10')).toBe(false);
    expect(isInvoiceOverdue(sample('DELETED'), '2026-04-10')).toBe(false);
  });

  it('counts calendar days past the due date and clamps to zero', () => {
    const iso = '2026-03-01T11:00:00.000Z';
    expect(overdueDays(iso, '2026-03-15')).toBe(0);
    expect(overdueDays(iso, '2026-03-31')).toBe(0);
    expect(overdueDays(iso, '2026-04-01')).toBe(1);
    expect(overdueDays(iso, '2026-04-15')).toBe(15);
    expect(overdueDays('2026-12-15T11:00:00.000Z', '2027-01-20')).toBe(6);
  });
});
