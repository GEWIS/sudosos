import { ApiError, type InvoiceEntryResponse } from '@sudosos/api';
import { getApiErrorCode } from '../../../lib/api-error.pure';

export type InvoiceErrorKey = 'conflict' | 'notFound' | 'refused' | 'general';

export type InvoicePdfErrorKey = 'service' | 'other';

export function sortEntries(entries: readonly InvoiceEntryResponse[]): InvoiceEntryResponse[] {
  return [...entries].sort(
    (a, b) =>
      a.description.localeCompare(b.description) ||
      a.vatPercentage - b.vatPercentage ||
      a.priceInclVat.amount - b.priceInclVat.amount ||
      (a.transactionId ?? 0) - (b.transactionId ?? 0),
  );
}

export function invoiceErrorKey(error: unknown): InvoiceErrorKey {
  if (getApiErrorCode(error) === 'INVOICE_CONFLICT') return 'conflict';
  if (!(error instanceof ApiError)) return 'general';
  if (error.status === 404) return 'notFound';
  return error.status === 400 ? 'refused' : 'general';
}

export function pdfErrorKey(error: unknown): InvoicePdfErrorKey {
  return getApiErrorCode(error) === 'PDF_SERVICE_FAILED' ? 'service' : 'other';
}
