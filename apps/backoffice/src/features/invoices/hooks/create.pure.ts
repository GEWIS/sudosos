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
  return [transaction.pointOfSale.name, sellerNames(transaction)].filter(Boolean).join(' \u00B7 ');
}

export function purchaseLineKey(
  productName: string,
  vatPercentage: number,
  unitPriceInclVatCents: number,
): string {
  return JSON.stringify([productName, vatPercentage, unitPriceInclVatCents]);
}

export interface AggregatedPurchaseLine {
  key: string;
  productName: string;
  vatPercentage: number;
  unitPriceInclVatCents: number;
  quantity: number;
  totalInclVatCents: number;
  transactionIds: number[];
  totalQuantity: number;
}

export function aggregatePurchaseLines(
  transactions: readonly TransactionResponse[],
  selected?: ReadonlySet<number>,
): AggregatedPurchaseLine[] {
  const groups = new Map<
    string,
    {
      productName: string;
      vatPercentage: number;
      unitPriceInclVatCents: number;
      quantity: number;
      totalQuantity: number;
      transactionIds: Set<number>;
    }
  >();

  for (const transaction of sortPurchases(transactions)) {
    const included = selected ? selected.has(transaction.id) : true;
    for (const { subTransactionRows } of transaction.subTransactions) {
      for (const row of subTransactionRows) {
        const productName = row.product.name;
        const vatPercentage = row.product.vat.percentage;
        const unitPriceInclVatCents = row.product.priceInclVat.amount;
        const key = purchaseLineKey(productName, vatPercentage, unitPriceInclVatCents);
        const existing = groups.get(key);
        if (existing) {
          if (included) existing.quantity += row.amount;
          existing.totalQuantity += row.amount;
          existing.transactionIds.add(transaction.id);
        } else {
          groups.set(key, {
            productName,
            vatPercentage,
            unitPriceInclVatCents,
            quantity: included ? row.amount : 0,
            totalQuantity: row.amount,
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
      totalQuantity: group.totalQuantity,
    }))
    .sort(
      (a, b) =>
        b.unitPriceInclVatCents * b.totalQuantity - a.unitPriceInclVatCents * a.totalQuantity ||
        b.totalQuantity - a.totalQuantity ||
        a.productName.localeCompare(b.productName) ||
        a.vatPercentage - b.vatPercentage ||
        a.unitPriceInclVatCents - b.unitPriceInclVatCents,
    );
}

export function lineQuantityInTransaction(
  transaction: TransactionResponse,
  lineKey: string,
): number {
  let quantity = 0;
  for (const { subTransactionRows } of transaction.subTransactions) {
    for (const row of subTransactionRows) {
      const key = purchaseLineKey(
        row.product.name,
        row.product.vat.percentage,
        row.product.priceInclVat.amount,
      );
      if (key === lineKey) quantity += row.amount;
    }
  }
  return quantity;
}

export function otherItemsSummary(
  transaction: TransactionResponse,
  excludeKey: string,
): string {
  const counts = new Map<string, number>();
  for (const { subTransactionRows } of transaction.subTransactions) {
    for (const row of subTransactionRows) {
      const key = purchaseLineKey(
        row.product.name,
        row.product.vat.percentage,
        row.product.priceInclVat.amount,
      );
      if (key === excludeKey) continue;
      counts.set(row.product.name, (counts.get(row.product.name) ?? 0) + row.amount);
    }
  }
  return [...counts].map(([name, amount]) => `${amount}x ${name}`).join(', ');
}
