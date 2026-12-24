import { apiClient, type TransferResponse } from '@sudosos/api';
import type { BaseUserResponse, TransactionResponse } from '@sudosos/api';
import { describeEntry, type LedgerEntry } from '../../describe.pure';

export const ACCOUNT_ID = 7;
export const AT = '2026-12-14T10:30:00Z';
export const PURCHASE_NAME = 'BAC Borrel';

export const me: BaseUserResponse = { id: ACCOUNT_ID, firstName: 'Sam', lastName: 'Smith' };
export const alex: BaseUserResponse = { id: 8, firstName: 'Alex', lastName: 'Jones' };
export const bar: BaseUserResponse = { id: 20, firstName: 'Bar', lastName: 'Organ' };
export const kitchen: BaseUserResponse = { id: 21, firstName: 'Kitchen', lastName: 'Organ' };

export function money(amount: number) {
  return { amount, currency: 'EUR', precision: 2 };
}

export function transfer(id: number, extra: Partial<TransferResponse> = {}): TransferResponse {
  return {
    id,
    createdAt: AT,
    description: 'Internal note nobody should see',
    amount: money(1000),
    amountInclVat: money(1000),
    to: me,
    ...extra,
  } as TransferResponse;
}

export function transferEntry(mutation: TransferResponse): LedgerEntry {
  return describeEntry({ type: 'transfer', mutation }, ACCOUNT_ID) as LedgerEntry;
}

function lineRows(rows: Array<[number, string, number, number]>) {
  return rows.map(([id, name, amount, total]) => ({
    id,
    product: { id, name, revision: 1, priceInclVat: money(total / amount), vat: { id: 1, percentage: 9, hidden: false } },
    amount,
    totalPriceInclVat: money(total),
    invoiceId: null,
  }));
}

export const purchase: TransactionResponse = {
  id: 55,
  version: 1,
  createdAt: AT,
  from: me,
  createdBy: me,
  pointOfSale: { id: 3, name: PURCHASE_NAME, revision: 1, useAuthentication: false },
  paidByTerminal: false,
  totalPriceInclVat: money(850),
  subTransactions: [
    {
      id: 1,
      to: bar,
      container: { id: 1, name: 'Drinks', public: true, revision: 1 },
      totalPriceInclVat: money(550),
      subTransactionRows: lineRows([
        [1, 'Beer', 2, 300],
        [2, 'Cola', 1, 250],
      ]),
    },
    {
      id: 2,
      to: kitchen,
      container: { id: 2, name: 'Snacks', public: true, revision: 1 },
      totalPriceInclVat: money(300),
      subTransactionRows: lineRows([[3, 'Crisps', 3, 300]]),
    },
  ],
};

export function transactionEntry(mutation: TransactionResponse): LedgerEntry {
  return describeEntry(
    { type: 'transaction', mutation: { ...mutation, value: mutation.totalPriceInclVat } },
    ACCOUNT_ID,
  ) as LedgerEntry;
}

export type Route = () => Response | Promise<Response>;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export const hang: Route = () => new Promise<Response>(() => undefined);

export function stubApi(routes: Record<string, Route>): void {
  apiClient.setConfig({
    baseUrl: '/api/v1',
    fetch: (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url, 'http://localhost').pathname.replace(/^\/api\/v1/, '');
      const route = routes[path];
      return Promise.resolve(route === undefined ? json({ message: 'Not found' }, 404) : route());
    },
  });
}
