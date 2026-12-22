import type { BaseInvoiceResponse, InvoiceResponse, InvoiceState } from '@sudosos/api';
import { amsterdamToday, dueDay } from './days.pure';
import { linesFromEntries, vatTotals } from './vat.pure';

const DAY_MS = 86_400_000;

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

export function isInvoiceOverdue(
  invoice: Pick<BaseInvoiceResponse, 'currentState' | 'date'>,
  today?: string,
): boolean {
  return invoice.currentState.state === 'SENT' && dueDay(invoice.date) < (today ?? amsterdamToday());
}

export function overdueDays(invoiceDateIso: string, today?: string): number {
  const dueMs = Date.parse(`${dueDay(invoiceDateIso)}T00:00:00.000Z`);
  const todayMs = Date.parse(`${today ?? amsterdamToday()}T00:00:00.000Z`);
  return Math.max(0, Math.round((todayMs - dueMs) / DAY_MS));
}
