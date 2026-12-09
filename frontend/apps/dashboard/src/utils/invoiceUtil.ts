import type * as yup from 'yup';
import type {
  CreateInvoiceRequest,
  InvoiceEntryResponse,
  TransactionResponse,
  TransferResponse,
} from '@gewis/sudosos-client';
import type { createInvoiceObject } from '@/utils/validation-schema';

/** Whether the entries do not add up to the transfer. */
export function isDirty(entries: InvoiceEntryResponse[], transfer?: TransferResponse): boolean {
  if (!transfer) return false;
  const entryTotal = entries.reduce((sum, entry) => sum + entry.priceInclVat.amount * entry.amount, 0);
  return entryTotal !== transfer.amountInclVat.amount;
}

/**
 * Builds the request for POST /invoices from the create form.
 */
export function toCreateInvoiceRequest(
  values: yup.InferType<typeof createInvoiceObject>,
  byId: number,
): CreateInvoiceRequest {
  return {
    forId: values.forId,
    byId,
    addressee: values.addressee,
    description: values.description,
    reference: values.reference,
    transactionIDs: values.transactionIDs,
    street: values.street,
    postalCode: values.postalCode,
    city: values.city,
    country: values.country,
    date: values.date,
    attention: values.attention,
    amount: values.transactionTotal,
  };
}

/**
 * The invoice entries the backend creates for these transactions: one per sub-transaction row.
 */
export function transactionsToInvoiceEntries(transactions: TransactionResponse[]): InvoiceEntryResponse[] {
  return transactions
    .flatMap((transaction) => transaction.subTransactions)
    .flatMap((subTransaction) => subTransaction.subTransactionRows)
    .map((row) => ({
      description: row.product.name,
      amount: row.amount,
      priceInclVat: row.product.priceInclVat,
      vatPercentage: row.product.vat.percentage,
      custom: false,
    }));
}
