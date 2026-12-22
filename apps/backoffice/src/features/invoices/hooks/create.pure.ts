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

export function itemsSummary(transaction: TransactionResponse): string {
  const counts = new Map<string, number>();
  for (const { subTransactionRows } of transaction.subTransactions) {
    for (const { amount, product } of subTransactionRows) {
      counts.set(product.name, (counts.get(product.name) ?? 0) + amount);
    }
  }
  return [...counts].map(([name, amount]) => `${amount}× ${name}`).join(', ');
}
