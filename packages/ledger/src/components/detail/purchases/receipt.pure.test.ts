import type { TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_ID, bar, kitchen, money, purchase } from '../detail.fixtures';
import { receiptLines, receiptTotalCents, transactionValueForAccount } from './receipt.pure';

describe('receipt helpers', () => {
  it('returns all lines and full total when sellerId is omitted', () => {
    expect(receiptLines(purchase).map((line) => line.product.name)).toEqual(['Beer', 'Cola', 'Crisps']);
    expect(receiptTotalCents(purchase)).toBe(850);
  });

  it('filters lines and total to the seller organ subTransactions', () => {
    expect(receiptLines(purchase, bar.id).map((line) => line.product.name)).toEqual(['Beer', 'Cola']);
    expect(receiptTotalCents(purchase, bar.id)).toBe(550);
    expect(receiptLines(purchase, kitchen.id).map((line) => line.product.name)).toEqual(['Crisps']);
    expect(receiptTotalCents(purchase, kitchen.id)).toBe(300);
  });

  it('combines multiple subTransactions owned by the same seller organ', () => {
    const multiContainer: TransactionResponse = {
      ...purchase,
      subTransactions: [
        purchase.subTransactions[0]!,
        { ...purchase.subTransactions[1]!, to: bar },
      ],
    };
    expect(receiptLines(multiContainer, bar.id).map((line) => line.product.name)).toEqual(['Beer', 'Cola', 'Crisps']);
    expect(receiptTotalCents(multiContainer, bar.id)).toBe(850);
    expect(transactionValueForAccount(multiContainer, bar.id)).toEqual(money(850));
  });

  it('falls back to all lines and transaction total if sellerId matches no subTransaction', () => {
    expect(receiptLines(purchase, 999).map((line) => line.product.name)).toEqual(['Beer', 'Cola', 'Crisps']);
    expect(receiptTotalCents(purchase, 999)).toBe(850);
    expect(transactionValueForAccount(purchase, 999)).toEqual(money(850));
  });

  it('returns the account share for transactionValueForAccount', () => {
    expect(transactionValueForAccount(purchase, ACCOUNT_ID)).toEqual(money(850));
    expect(transactionValueForAccount(purchase, bar.id)).toEqual(money(550));
    expect(transactionValueForAccount(purchase, kitchen.id)).toEqual(money(300));
  });

  it('surfaces a mismatched subTransaction unit instead of summing across currencies', () => {
    const mixedCurrency: TransactionResponse = {
      ...purchase,
      subTransactions: [
        purchase.subTransactions[0]!,
        {
          ...purchase.subTransactions[1]!,
          to: bar,
          totalPriceInclVat: { amount: 300, currency: 'USD', precision: 2 },
        },
      ],
    };
    expect(transactionValueForAccount(mixedCurrency, bar.id)).toEqual({
      amount: 300,
      currency: 'USD',
      precision: 2,
    });
  });
});
