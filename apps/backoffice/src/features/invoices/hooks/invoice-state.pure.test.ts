import type { InvoiceResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { canCancelInvoice, canEditInvoice, driftCents, nextStates } from './invoice-state.pure';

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
});
