import type { InvoiceEntryResponse, TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { linesFromEntries, linesFromTransactions, vatTotals } from './vat.pure';

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

describe('vatTotals', () => {
  it('rounds per unit, not per line', () => {
    expect(vatTotals([{ priceInclVatCents: 100, quantity: 3, vatPercentage: 21 }])).toEqual({
      bands: [{ rate: 21, exclCents: 249, vatCents: 51, inclCents: 300 }],
      exclCents: 249,
      vatCents: 51,
      inclCents: 300,
    });
  });

  it('groups lines into bands by ascending rate', () => {
    expect(
      vatTotals([
        { priceInclVatCents: 121, quantity: 1, vatPercentage: 21 },
        { priceInclVatCents: 50, quantity: 2, vatPercentage: 0 },
        { priceInclVatCents: 109, quantity: 1, vatPercentage: 9 },
        { priceInclVatCents: 242, quantity: 2, vatPercentage: 21 },
      ]),
    ).toEqual({
      bands: [
        { rate: 0, exclCents: 100, vatCents: 0, inclCents: 100 },
        { rate: 9, exclCents: 100, vatCents: 9, inclCents: 109 },
        { rate: 21, exclCents: 500, vatCents: 105, inclCents: 605 },
      ],
      exclCents: 700,
      vatCents: 114,
      inclCents: 814,
    });
  });

  it('is empty without lines', () => {
    expect(vatTotals([])).toEqual({ bands: [], exclCents: 0, vatCents: 0, inclCents: 0 });
  });
});

describe('VAT lines', () => {
  it('reads the unit price, quantity and rate of invoice entries', () => {
    const entries = [
      { priceInclVat: euros(150), amount: 4, vatPercentage: 9 },
    ] as InvoiceEntryResponse[];
    expect(linesFromEntries(entries)).toEqual([
      { priceInclVatCents: 150, quantity: 4, vatPercentage: 9 },
    ]);
  });

  it('reads every row of every subtransaction', () => {
    const row = (price: number, percentage: number, amount: number) => ({
      amount,
      product: { priceInclVat: euros(price), vat: { percentage } },
    });
    const transactions = [
      {
        subTransactions: [
          { subTransactionRows: [row(100, 21, 3), row(200, 9, 1)] },
          { subTransactionRows: [row(50, 0, 2)] },
        ],
      },
      { subTransactions: [{ subTransactionRows: [row(75, 21, 1)] }] },
    ] as unknown as TransactionResponse[];
    expect(linesFromTransactions(transactions)).toEqual([
      { priceInclVatCents: 100, quantity: 3, vatPercentage: 21 },
      { priceInclVatCents: 200, quantity: 1, vatPercentage: 9 },
      { priceInclVatCents: 50, quantity: 2, vatPercentage: 0 },
      { priceInclVatCents: 75, quantity: 1, vatPercentage: 21 },
    ]);
  });
});
