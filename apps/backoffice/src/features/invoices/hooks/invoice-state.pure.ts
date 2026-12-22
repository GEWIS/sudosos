import type { InvoiceResponse, InvoiceState } from '@sudosos/api';
import { linesFromEntries, vatTotals } from './vat.pure';

export function canEditInvoice(state: InvoiceState): boolean {
  return state === 'CREATED';
}

export function canCancelInvoice(state: InvoiceState): boolean {
  return state === 'CREATED' || state === 'SENT';
}

export function nextStates(state: InvoiceState): ('SENT' | 'PAID')[] {
  if (state === 'CREATED') return ['SENT', 'PAID'];
  return state === 'SENT' ? ['PAID'] : [];
}

export function driftCents(invoice: InvoiceResponse): number {
  return invoice.totalInclVat.amount - vatTotals(linesFromEntries(invoice.invoiceEntries)).inclCents;
}
