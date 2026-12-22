import type {
  CreateInvoiceRequest,
  InvoiceResponse,
  TransactionResponse,
  UpdateInvoiceRequest,
} from '@sudosos/api';
import { z } from 'zod';
import { billingAddressShape, optionalText, requiredText } from '../../../lib/billing-address.pure';
import { invoiceDateToIso, isDay, isoToDay } from './days.pure';
import { linesFromTransactions, vatTotals } from './vat.pure';

export const INVOICABLE_USER_TYPES = ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE'] as const;

export const createInvoiceSchema = z.object({
  addressee: requiredText,
  attention: optionalText,
  ...billingAddressShape,
  reference: requiredText,
  description: requiredText,
  date: z.string().refine(isDay, 'required'),
});

export const editInvoiceSchema = createInvoiceSchema.extend({ description: optionalText });

export type CreateInvoiceFormValues = z.infer<typeof createInvoiceSchema>;
export type EditInvoiceFormValues = z.infer<typeof editInvoiceSchema>;

export function toCreateInvoiceRequest(
  values: CreateInvoiceFormValues,
  recipientId: number,
  transactions: readonly TransactionResponse[],
): CreateInvoiceRequest {
  const { attention, date, ...fields } = values;
  return {
    ...fields,
    ...(attention ? { attention } : {}),
    date: invoiceDateToIso(date),
    forId: recipientId,
    transactionIDs: transactions.map((transaction) => transaction.id),
    amount: {
      amount: vatTotals(linesFromTransactions(transactions)).inclCents,
      currency: 'EUR',
      precision: 2,
    },
  };
}

export function toInvoiceFormValues(invoice: InvoiceResponse): EditInvoiceFormValues {
  const text = (value: string | null) => value?.trim() ?? '';
  return {
    addressee: text(invoice.addressee),
    attention: text(invoice.attention),
    street: text(invoice.street),
    postalCode: text(invoice.postalCode),
    city: text(invoice.city),
    country: text(invoice.country),
    reference: text(invoice.reference),
    description: text(invoice.description),
    date: isoToDay(invoice.date),
  };
}

export function toUpdateInvoiceRequest(
  values: EditInvoiceFormValues,
  invoice: InvoiceResponse,
): UpdateInvoiceRequest | null {
  const initial = toInvoiceFormValues(invoice);
  const patch: UpdateInvoiceRequest = {};
  for (const key of Object.keys(initial) as (keyof EditInvoiceFormValues)[]) {
    if (values[key] === initial[key]) continue;
    patch[key] = key === 'date' ? invoiceDateToIso(values.date) : values[key];
  }
  return Object.keys(patch).length > 0 ? patch : null;
}
