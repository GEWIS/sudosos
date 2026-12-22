import { ApiError, type TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  aggregatePurchaseLines,
  createErrorKey,
  lineQuantityInTransaction,
  otherItemsSummary,
  previewErrorKey,
  purchaseLineKey,
  purchaseSource,
  sellerNames,
  sortPurchases,
} from './create.pure';

const failure = (status: number, code?: string) =>
  new ApiError(status, 'nope', code ? { code } : undefined);

const money = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

const purchase = (id: number, createdAt: string) =>
  ({
    id,
    createdAt,
    pointOfSale: { id: 1, name: 'BAC Borrel' },
    subTransactions: [
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [
          { amount: 2, product: { name: 'Grolsch', priceInclVat: money(121), vat: { percentage: 21 } } },
          { amount: 1, product: { name: 'Cola', priceInclVat: money(150), vat: { percentage: 9 } } },
        ],
      },
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [
          { amount: 3, product: { name: 'Grolsch', priceInclVat: money(121), vat: { percentage: 21 } } },
        ],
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
  it('names each seller once and formats purchaseSource', () => {
    expect(sellerNames(purchase(1, ''))).toBe('BAC');
    expect(purchaseSource(purchase(1, ''))).toBe('BAC Borrel \u00B7 BAC');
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
  const makeTx = (
    id: number,
    rows: Array<{ name: string; vat: number; price: number; amount: number }>[],
    createdAt = `2026-12-0${id}T20:00:00.000Z`,
  ): TransactionResponse =>
    ({
      id,
      createdAt,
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

  it('groups by product name, vat percentage and unit price, sorts transactionIds by date then id, and sorts lines by total desc then name asc', () => {
    const result = aggregatePurchaseLines([
      makeTx(
        2,
        [
          [
            { name: 'Beer fust', vat: 21, price: 12000, amount: 1 },
            { name: 'Grolsch', vat: 21, price: 121, amount: 5 },
            { name: 'Apple juice', vat: 9, price: 150, amount: 2 },
            { name: 'Cola', vat: 9, price: 200, amount: 1 },
          ],
        ],
        '2026-12-02T20:00:00.000Z',
      ),
      makeTx(
        1,
        [
          [
            { name: 'Cola', vat: 9, price: 150, amount: 2 },
            { name: 'Grolsch', vat: 21, price: 121, amount: 3 },
          ],
          [{ name: 'Grolsch', vat: 21, price: 121, amount: 2 }],
        ],
        '2026-12-01T20:00:00.000Z',
      ),
    ]);

    expect(result).toEqual([
      {
        key: purchaseLineKey('Beer fust', 21, 12000),
        productName: 'Beer fust',
        vatPercentage: 21,
        unitPriceInclVatCents: 12000,
        quantity: 1,
        totalInclVatCents: 12000,
        transactionIds: [2],
        totalQuantity: 1,
      },
      {
        key: purchaseLineKey('Grolsch', 21, 121),
        productName: 'Grolsch',
        vatPercentage: 21,
        unitPriceInclVatCents: 121,
        quantity: 10,
        totalInclVatCents: 1210,
        transactionIds: [1, 2],
        totalQuantity: 10,
      },
      {
        key: purchaseLineKey('Apple juice', 9, 150),
        productName: 'Apple juice',
        vatPercentage: 9,
        unitPriceInclVatCents: 150,
        quantity: 2,
        totalInclVatCents: 300,
        transactionIds: [2],
        totalQuantity: 2,
      },
      {
        key: purchaseLineKey('Cola', 9, 150),
        productName: 'Cola',
        vatPercentage: 9,
        unitPriceInclVatCents: 150,
        quantity: 2,
        totalInclVatCents: 300,
        transactionIds: [1],
        totalQuantity: 2,
      },
      {
        key: purchaseLineKey('Cola', 9, 200),
        productName: 'Cola',
        vatPercentage: 9,
        unitPriceInclVatCents: 200,
        quantity: 1,
        totalInclVatCents: 200,
        transactionIds: [2],
        totalQuantity: 1,
      },
    ]);
  });

  it('breaks ties on identical total, quantity, and name by VAT percentage and unit price', () => {
    const result = aggregatePurchaseLines([
      makeTx(1, [
        [
          { name: 'Snack', vat: 21, price: 200, amount: 1 },
          { name: 'Snack', vat: 9, price: 200, amount: 1 },
        ],
      ]),
    ]);
    expect(result.map((line) => line.vatPercentage)).toEqual([9, 21]);
    expect(
      sortPurchases([
        { ...makeTx(4, []), createdAt: undefined as unknown as string },
        { ...makeTx(2, []), createdAt: undefined as unknown as string },
      ]).map((tx) => tx.id),
    ).toEqual([2, 4]);
  });

  it('tracks selected quantity separately from totalQuantity and keeps all transactionIds and sort order when unselected', () => {
    const transactions = [
      makeTx(1, [[{ name: 'Cola', vat: 9, price: 150, amount: 2 }]], '2026-12-01T20:00:00.000Z'),
      makeTx(
        2,
        [
          [
            { name: 'Beer fust', vat: 21, price: 12000, amount: 1 },
            { name: 'Cola', vat: 9, price: 150, amount: 3 },
          ],
        ],
        '2026-12-02T20:00:00.000Z',
      ),
    ];

    const result = aggregatePurchaseLines(transactions, new Set([1]));

    expect(result).toEqual([
      {
        key: purchaseLineKey('Beer fust', 21, 12000),
        productName: 'Beer fust',
        vatPercentage: 21,
        unitPriceInclVatCents: 12000,
        quantity: 0,
        totalInclVatCents: 0,
        transactionIds: [2],
        totalQuantity: 1,
      },
      {
        key: purchaseLineKey('Cola', 9, 150),
        productName: 'Cola',
        vatPercentage: 9,
        unitPriceInclVatCents: 150,
        quantity: 2,
        totalInclVatCents: 300,
        transactionIds: [1, 2],
        totalQuantity: 5,
      },
    ]);
  });
});

describe('lineQuantityInTransaction and otherItemsSummary', () => {
  it('sums the target line across subTransactions and summarizes the remaining products', () => {
    const tx = purchase(1, '2026-12-01T20:00:00.000Z');
    const grolschKey = purchaseLineKey('Grolsch', 21, 121);
    const colaKey = purchaseLineKey('Cola', 9, 150);

    expect(lineQuantityInTransaction(tx, grolschKey)).toBe(5);
    expect(lineQuantityInTransaction(tx, colaKey)).toBe(1);
    expect(otherItemsSummary(tx, grolschKey)).toBe('1x Cola');
    expect(otherItemsSummary(tx, colaKey)).toBe('5x Grolsch');
  });

  it('returns an empty string when the expanded product is the only item in the transaction', () => {
    const single = {
      id: 7,
      createdAt: '2026-12-01T20:00:00.000Z',
      pointOfSale: { id: 1, name: 'BAC Borrel' },
      subTransactions: [
        {
          to: { firstName: 'BAC', lastName: '' },
          subTransactionRows: [
            {
              amount: 14,
              product: { name: 'Grolsch', priceInclVat: money(121), vat: { percentage: 21 } },
            },
          ],
        },
      ],
    } as unknown as TransactionResponse;

    expect(otherItemsSummary(single, purchaseLineKey('Grolsch', 21, 121))).toBe('');
  });
});
