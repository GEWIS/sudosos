import type { DineroObjectResponse, TransactionResponse } from '@sudosos/api';

function selectedSubTransactions(
  transaction: TransactionResponse,
  sellerId?: number,
): TransactionResponse['subTransactions'] {
  if (sellerId === undefined) return transaction.subTransactions;
  const matching = transaction.subTransactions.filter((sub) => sub.to?.id === sellerId);
  return matching.length > 0 ? matching : transaction.subTransactions;
}

export function receiptLines(transaction: TransactionResponse, sellerId?: number) {
  return selectedSubTransactions(transaction, sellerId).flatMap((sub) =>
    sub.subTransactionRows.map((row) => ({ key: `${sub.id}-${row.id}`, ...row })),
  );
}

export function receiptTotalCents(transaction: TransactionResponse, sellerId?: number): number {
  if (sellerId === undefined) return transaction.totalPriceInclVat.amount;
  const matching = transaction.subTransactions.filter((sub) => sub.to?.id === sellerId);
  if (matching.length === 0) return transaction.totalPriceInclVat.amount;
  return matching.reduce((sum, sub) => sum + sub.totalPriceInclVat.amount, 0);
}

export function transactionValueForAccount(
  transaction: TransactionResponse,
  accountId: number,
): DineroObjectResponse {
  if (transaction.from?.id === accountId) return transaction.totalPriceInclVat;
  const matching = transaction.subTransactions.filter((sub) => sub.to?.id === accountId);
  if (matching.length === 0) return transaction.totalPriceInclVat;
  const first = matching[0]!.totalPriceInclVat;
  const mismatched = matching.find(
    (sub) => sub.totalPriceInclVat.currency !== first.currency || sub.totalPriceInclVat.precision !== first.precision,
  );
  if (mismatched !== undefined) return mismatched.totalPriceInclVat;
  return {
    currency: first.currency,
    precision: first.precision,
    amount: matching.reduce((sum, sub) => sum + sub.totalPriceInclVat.amount, 0),
  };
}
