import { ApiError, type InvoiceEntryResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { invoiceErrorKey, pdfErrorKey, sortEntries } from './detail.pure';

function entry(
  description: string,
  cents: number,
  transactionId: number | null,
): InvoiceEntryResponse {
  return {
    description,
    amount: 1,
    priceInclVat: { amount: cents, currency: 'EUR', precision: 2 },
    vatPercentage: 21,
    custom: false,
    transactionId,
  };
}

describe('sortEntries', () => {
  it('orders by description, then price, then transaction, without touching the input', () => {
    const input = [
      entry('Soda', 100, 2),
      entry('Beer', 200, 9),
      entry('Beer', 100, 5),
      entry('Beer', 100, 3),
    ];

    expect(
      sortEntries(input).map((item) => [
        item.description,
        item.priceInclVat.amount,
        item.transactionId,
      ]),
    ).toEqual([
      ['Beer', 100, 3],
      ['Beer', 100, 5],
      ['Beer', 200, 9],
      ['Soda', 100, 2],
    ]);
    expect(input[0]!.description).toBe('Soda');
  });
});

describe('invoiceErrorKey', () => {
  it('maps codes and statuses to translation keys, never to backend text', () => {
    expect(invoiceErrorKey(new ApiError(409, 'raw', { code: 'INVOICE_CONFLICT' }))).toBe(
      'conflict',
    );
    expect(invoiceErrorKey(new ApiError(404, 'raw', { code: 'INVOICE_NOT_FOUND' }))).toBe(
      'notFound',
    );
    expect(invoiceErrorKey(new ApiError(400, 'raw', { errors: ['raw'] }))).toBe('refused');
    expect(invoiceErrorKey(new ApiError(500, 'raw'))).toBe('general');
    expect(invoiceErrorKey(new Error('offline'))).toBe('general');
  });
});

describe('pdfErrorKey', () => {
  it('tells a PDF service failure apart from anything else', () => {
    expect(pdfErrorKey(new ApiError(502, 'raw', { code: 'PDF_SERVICE_FAILED' }))).toBe('service');
    expect(pdfErrorKey(new ApiError(502, 'bad gateway'))).toBe('other');
    expect(pdfErrorKey(new Error('offline'))).toBe('other');
  });
});
