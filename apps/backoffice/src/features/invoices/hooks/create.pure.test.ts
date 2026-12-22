import { ApiError, type TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  aggregatePurchaseLines,
  createErrorKey,
  itemsSummary,
  previewErrorKey,
  purchaseSource,
  sellerNames,
  sortPurchases,
  summarizeLinePreview,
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

describe('aggregatePurchaseLines', () => {
  const money = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

  const makeTx = (
    id: number,
    rows: Array<{ name: string; vat: number; price: number; amount: number }>[],
  ): TransactionResponse =>
    ({
      id,
      createdAt: `2026-12-0${id}T20:00:00.000Z`,
      pointOfSale: { id: 1, name: 'BAC Borrel' },
      totalPriceInclVat: money(0),
      subTransactions: rows.map((subRows) => ({
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: subRows.map(({ name, vat, price, amount }) => ({
          amount,
          product: { name, priceInclVat: money(price), vat: { percentage: vat } },
        })),
      })),
    }) as unknown as TransactionResponse;

  it('returns an empty list for no transactions', () => {
    expect(aggregatePurchaseLines([])).toEqual([]);
  });

  it('groups by product name, vat percentage and unit price, deduplicates transactionIds, and sorts by total desc then name asc', () => {
    const result = aggregatePurchaseLines([
      makeTx(1, [
        [
          { name: 'Cola', vat: 9, price: 150, amount: 2 },
          { name: 'Grolsch', vat: 21, price: 121, amount: 3 },
        ],
        [{ name: 'Grolsch', vat: 21, price: 121, amount: 2 }],
      ]),
      makeTx(2, [
        [
          { name: 'Beer fust', vat: 21, price: 12000, amount: 1 },
          { name: 'Grolsch', vat: 21, price: 121, amount: 5 },
          { name: 'Apple juice', vat: 9, price: 150, amount: 2 },
          { name: 'Cola', vat: 9, price: 200, amount: 1 },
        ],
      ]),
    ]);

    expect(result).toEqual([
      {
        key: JSON.stringify(['Beer fust', 21, 12000]),
        productName: 'Beer fust',
        vatPercentage: 21,
        unitPriceInclVatCents: 12000,
        quantity: 1,
        totalInclVatCents: 12000,
        transactionIds: [2],
      },
      {
        key: JSON.stringify(['Grolsch', 21, 121]),
        productName: 'Grolsch',
        vatPercentage: 21,
        unitPriceInclVatCents: 121,
        quantity: 10,
        totalInclVatCents: 1210,
        transactionIds: [1, 2],
      },
      {
        key: JSON.stringify(['Apple juice', 9, 150]),
        productName: 'Apple juice',
        vatPercentage: 9,
        unitPriceInclVatCents: 150,
        quantity: 2,
        totalInclVatCents: 300,
        transactionIds: [2],
      },
      {
        key: JSON.stringify(['Cola', 9, 150]),
        productName: 'Cola',
        vatPercentage: 9,
        unitPriceInclVatCents: 150,
        quantity: 2,
        totalInclVatCents: 300,
        transactionIds: [1],
      },
      {
        key: JSON.stringify(['Cola', 9, 200]),
        productName: 'Cola',
        vatPercentage: 9,
        unitPriceInclVatCents: 200,
        quantity: 1,
        totalInclVatCents: 200,
        transactionIds: [2],
      },
    ]);
  });
});

describe('summarizeLinePreview', () => {
  const line = (productName: string) => ({
    key: productName,
    productName,
    vatPercentage: 21,
    unitPriceInclVatCents: 100,
    quantity: 1,
    totalInclVatCents: 100,
    transactionIds: [1],
  });

  it('returns zero count for no lines', () => {
    expect(summarizeLinePreview([])).toEqual({ count: 0, names: [], more: 0 });
  });

  it('lists up to three names and counts the remaining lines', () => {
    expect(summarizeLinePreview([line('A'), line('B'), line('C')])).toEqual({
      count: 3,
      names: ['A', 'B', 'C'],
      more: 0,
    });
    expect(summarizeLinePreview([line('A'), line('B'), line('C'), line('D'), line('E')])).toEqual({
      count: 5,
      names: ['A', 'B', 'C'],
      more: 2,
    });
  });
});
