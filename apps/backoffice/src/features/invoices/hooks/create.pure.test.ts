import { ApiError, type TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  createErrorKey,
  itemsSummary,
  previewErrorKey,
  purchaseSource,
  sellerNames,
  sortPurchases,
} from './create.pure';

const failure = (status: number, code?: string) =>
  new ApiError(status, 'nope', code ? { code } : undefined);

const purchase = (id: number, createdAt: string) =>
  ({
    id,
    createdAt,
    pointOfSale: { id: 1, name: 'BAC Borrel' },
    subTransactions: [
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [
          { amount: 2, product: { name: 'Grolsch' } },
          { amount: 1, product: { name: 'Cola' } },
        ],
      },
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [{ amount: 3, product: { name: 'Grolsch' } }],
      },
    ],
  }) as unknown as TransactionResponse;

describe('createErrorKey', () => {
  it('tells a refusal from a conflict', () => {
    expect(createErrorKey(failure(400))).toBe('refused');
    expect(createErrorKey(failure(409))).toBe('conflict');
    expect(createErrorKey(failure(403))).toBe('general');
  });

  it('treats a lost or failed answer as unknown, because the invoice may exist', () => {
    expect(createErrorKey(new TypeError('Failed to fetch'))).toBe('unknown');
    expect(createErrorKey(failure(0))).toBe('unknown');
    expect(createErrorKey(failure(500))).toBe('unknown');
    expect(createErrorKey(failure(504))).toBe('unknown');
  });
});

describe('previewErrorKey', () => {
  it('separates the PDF service, a refusal and the rest', () => {
    expect(previewErrorKey(failure(502, 'PDF_SERVICE_FAILED'))).toBe('service');
    expect(previewErrorKey(failure(400))).toBe('refused');
    expect(previewErrorKey(new TypeError('Failed to fetch'))).toBe('other');
  });
});

describe('purchase rows', () => {
  it('adds up the same product and names each seller once', () => {
    expect(itemsSummary(purchase(1, ''))).toBe('5× Grolsch, 1× Cola');
    expect(sellerNames(purchase(1, ''))).toBe('BAC');
    expect(purchaseSource(purchase(1, ''))).toBe('BAC Borrel · BAC');
  });

  it('omits the separator in purchaseSource when a purchase has no seller names', () => {
    const bare = {
      id: 2,
      createdAt: '',
      pointOfSale: { id: 1, name: 'BAC Borrel' },
      subTransactions: [{ to: { firstName: '', lastName: '' }, subTransactionRows: [] }],
    } as unknown as TransactionResponse;
    expect(sellerNames(bare)).toBe('');
    expect(purchaseSource(bare)).toBe('BAC Borrel');
  });

  it('orders by date and then by number', () => {
    const sorted = sortPurchases([
      purchase(3, '2026-12-02T10:00:00.000Z'),
      purchase(2, '2026-12-02T10:00:00.000Z'),
      purchase(9, '2026-12-01T10:00:00.000Z'),
    ]);
    expect(sorted.map((transaction) => transaction.id)).toEqual([9, 2, 3]);
  });
});
