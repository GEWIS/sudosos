import { ApiError, type TransactionResponse } from '@sudosos/api';
import { pdfErrorKey } from './detail.pure';

export type CreateErrorKey = 'refused' | 'conflict' | 'general' | 'unknown';

export type PreviewErrorKey = 'service' | 'refused' | 'other';

export function createErrorKey(error: unknown): CreateErrorKey {
  if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) return 'unknown';
  if (error.status === 409) return 'conflict';
  return error.status === 400 ? 'refused' : 'general';
}

export function previewErrorKey(error: unknown): PreviewErrorKey {
  if (error instanceof ApiError && error.status === 400) return 'refused';
  return pdfErrorKey(error);
}

export function sortPurchases(transactions: readonly TransactionResponse[]): TransactionResponse[] {
  return [...transactions].sort(
    (a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id - b.id,
  );
}

export function sellerNames(transaction: TransactionResponse): string {
  const names = transaction.subTransactions
    .map(({ to }) => [to.firstName, to.lastName].filter(Boolean).join(' '))
    .filter(Boolean);
  return [...new Set(names)].join(', ');
}

export function purchaseSource(transaction: TransactionResponse): string {
  return [transaction.pointOfSale.name, sellerNames(transaction)].filter(Boolean).join(' · ');
}

export interface AggregatedPurchaseLine {
  key: string;
  productName: string;
  vatPercentage: number;
  unitPriceInclVatCents: number;
  quantity: number;
  totalInclVatCents: number;
  transactionIds: number[];
}

export function aggregatePurchaseLines(
  transactions: readonly TransactionResponse[],
): AggregatedPurchaseLine[] {
  const groups = new Map<
    string,
    {
      productName: string;
      vatPercentage: number;
      unitPriceInclVatCents: number;
      quantity: number;
      transactionIds: Set<number>;
    }
  >();

  for (const transaction of transactions) {
    for (const { subTransactionRows } of transaction.subTransactions) {
      for (const row of subTransactionRows) {
        const productName = row.product.name;
        const vatPercentage = row.product.vat.percentage;
        const unitPriceInclVatCents = row.product.priceInclVat.amount;
        const key = JSON.stringify([productName, vatPercentage, unitPriceInclVatCents]);
        const existing = groups.get(key);
        if (existing) {
          existing.quantity += row.amount;
          existing.transactionIds.add(transaction.id);
        } else {
          groups.set(key, {
            productName,
            vatPercentage,
            unitPriceInclVatCents,
            quantity: row.amount,
            transactionIds: new Set([transaction.id]),
          });
        }
      }
    }
  }

  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      productName: group.productName,
      vatPercentage: group.vatPercentage,
      unitPriceInclVatCents: group.unitPriceInclVatCents,
      quantity: group.quantity,
      totalInclVatCents: group.unitPriceInclVatCents * group.quantity,
      transactionIds: [...group.transactionIds],
    }))
    .sort(
      (a, b) =>
        b.totalInclVatCents - a.totalInclVatCents ||
        a.productName.localeCompare(b.productName) ||
        a.vatPercentage - b.vatPercentage ||
        a.unitPriceInclVatCents - b.unitPriceInclVatCents,
    );
}

export interface LinePreviewSummary {
  count: number;
  names: string[];
  more: number;
}

export function summarizeLinePreview(
  lines: readonly AggregatedPurchaseLine[],
  maxNames = 3,
): LinePreviewSummary {
  const names = lines.slice(0, maxNames).map((line) => line.productName);
  return {
    count: lines.length,
    names,
    more: Math.max(0, lines.length - names.length),
  };
}

export function itemsSummary(transaction: TransactionResponse): string {
  const counts = new Map<string, number>();
  for (const { subTransactionRows } of transaction.subTransactions) {
    for (const { amount, product } of subTransactionRows) {
      counts.set(product.name, (counts.get(product.name) ?? 0) + amount);
    }
  }
  return [...counts].map(([name, amount]) => `${amount}× ${name}`).join(', ');
}
