import type { InvoiceResponse, TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  createInvoiceSchema,
  editInvoiceSchema,
  INVOICABLE_USER_TYPES,
  toCreateInvoiceRequest,
  toInvoiceFormValues,
  toUpdateInvoiceRequest,
  type CreateInvoiceFormValues,
} from './forms.pure';

const values: CreateInvoiceFormValues = {
  addressee: 'GEWIS',
  attention: '',
  street: 'Den Dolech 2',
  postalCode: '5612 AZ',
  city: 'Eindhoven',
  country: 'Netherlands',
  reference: 'BAC-1',
  description: 'Drinks',
  date: '2026-12-15',
};

const invoice = {
  addressee: 'GEWIS',
  attention: 'Treasurer',
  street: 'Den Dolech 2',
  postalCode: '5612 AZ',
  city: 'Eindhoven',
  country: 'Netherlands',
  reference: 'BAC-1',
  description: 'Drinks',
  date: '2026-12-15T08:30:00.000Z',
} as InvoiceResponse;

const transaction = (id: number, price: number, amount: number) =>
  ({
    id,
    subTransactions: [
      {
        subTransactionRows: [
          { amount, product: { priceInclVat: { amount: price }, vat: { percentage: 21 } } },
        ],
      },
    ],
  }) as unknown as TransactionResponse;

const issues = (result: ReturnType<typeof createInvoiceSchema.safeParse>) =>
  result.error?.issues.map((issue) => [issue.path[0], issue.message]) ?? [];

describe('invoice form schemas', () => {
  it('accepts a filled form and trims text', () => {
    expect(createInvoiceSchema.parse({ ...values, reference: ' BAC-1 ' })).toEqual(values);
  });

  it('reports whitespace-only as required and 256 characters as tooLong', () => {
    const result = createInvoiceSchema.safeParse({
      ...values,
      addressee: '   ',
      reference: 'a'.repeat(256),
      attention: 'a'.repeat(256),
    });
    expect(issues(result)).toEqual([
      ['addressee', 'required'],
      ['attention', 'tooLong'],
      ['reference', 'tooLong'],
    ]);
  });

  it('requires a description on create but not on edit', () => {
    const empty = { ...values, description: '  ' };
    expect(issues(createInvoiceSchema.safeParse(empty))).toEqual([['description', 'required']]);
    expect(editInvoiceSchema.parse(empty).description).toBe('');
  });

  it('requires an existing day as invoice date', () => {
    for (const date of ['', '2026-02-31']) {
      expect(issues(createInvoiceSchema.safeParse({ ...values, date }))).toEqual([
        ['date', 'required'],
      ]);
    }
  });

  it('allows only the invoicable recipient types', () => {
    expect(INVOICABLE_USER_TYPES).toEqual(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE']);
  });
});

describe('toCreateInvoiceRequest', () => {
  it('sends the selected transactions and their sum', () => {
    expect(
      toCreateInvoiceRequest(values, 7, [transaction(1, 100, 3), transaction(2, 250, 1)]),
    ).toEqual({
      forId: 7,
      transactionIDs: [1, 2],
      amount: { amount: 550, currency: 'EUR', precision: 2 },
      addressee: 'GEWIS',
      street: 'Den Dolech 2',
      postalCode: '5612 AZ',
      city: 'Eindhoven',
      country: 'Netherlands',
      reference: 'BAC-1',
      description: 'Drinks',
      date: '2026-12-15T11:00:00.000Z',
    });
  });

  it('includes a filled attention', () => {
    const request = toCreateInvoiceRequest({ ...values, attention: 'Treasurer' }, 7, []);
    expect(request.attention).toBe('Treasurer');
  });
});

describe('toUpdateInvoiceRequest', () => {
  const unchanged = toInvoiceFormValues(invoice);

  it('reads the form values from an invoice', () => {
    expect(unchanged).toEqual({ ...values, attention: 'Treasurer' });
  });

  it('returns null when no field was edited', () => {
    expect(toUpdateInvoiceRequest(unchanged, [])).toBeNull();
  });

  it('sends exactly the edited fields, with cleared optional text as empty', () => {
    expect(
      toUpdateInvoiceRequest(
        { ...unchanged, attention: '', city: 'Tilburg', date: '2026-12-16' },
        ['attention', 'city', 'date'],
      ),
    ).toEqual({
      attention: '',
      city: 'Tilburg',
      date: '2026-12-16T11:00:00.000Z',
    });
  });

  it('reads stored surrounding whitespace and missing optional text as trimmed', () => {
    const stored = {
      ...invoice,
      reference: 'BAC-1 ',
      attention: null,
      description: null,
    } as unknown as InvoiceResponse;
    expect(toInvoiceFormValues(stored)).toMatchObject({
      reference: values.reference,
      attention: '',
      description: '',
    });
  });
});
