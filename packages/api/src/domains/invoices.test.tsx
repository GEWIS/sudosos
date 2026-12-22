// @vitest-environment happy-dom
import { QueryObserver, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  calculateFinesQueryKey,
  calculateTotalBalancesQueryKey,
  getAllBalanceQueryKey,
  getAllInvoicesQueryKey,
  getAllProductsQueryKey,
  getAllTransactionsQueryKey,
  getAllTransfersQueryKey,
  getAllUsersQueryKey,
  getBalanceIdQueryKey,
  getBalancesQueryKey,
  getEligibleTransactionsQueryKey,
  getInvoiceDriftQueryKey,
  getSingleInvoiceQueryKey,
  getSingleInvoiceUserQueryKey,
  getSingleTransactionQueryKey,
  getSingleTransferQueryKey,
  getTransactionInvoicesQueryKey,
  getTransferAggregateQueryKey,
  getTransferSummaryQueryKey,
  getUsersFinancialMutationsInfiniteQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersTransfersQueryKey,
} from '../generated/@tanstack/react-query.gen';
import type { CreateInvoiceRequest } from '../generated/types.gen';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  createInvoiceOptions,
  deleteInvoiceOptions,
  deleteInvoiceUserDefaultsOptions,
  downloadInvoicePdfOptions,
  eligibleInvoiceTransactionsOptions,
  invoiceAccountsToInvoiceOptions,
  invoiceDetailOptions,
  invoiceDriftOptions,
  INVOICES_PAGE_SIZE,
  invoicesListOptions,
  invoiceTransactionsOptions,
  invoiceUserDefaultsOptions,
  latestInvoiceOptions,
  previewInvoicePdfOptions,
  updateInvoiceOptions,
  upsertInvoiceUserDefaultsOptions,
  useCreateInvoice,
  useDeleteInvoice,
  useDeleteInvoiceUserDefaults,
  useDownloadInvoicePdf,
  useEligibleInvoiceTransactions,
  useInvoice,
  useInvoiceAccountsToInvoice,
  useInvoiceDrift,
  useInvoicesList,
  useInvoiceTransactions,
  useInvoiceUserDefaults,
  useLatestInvoice,
  usePreviewInvoicePdf,
  useUpdateInvoice,
  useUpsertInvoiceUserDefaults,
} from './invoices';

const draft: CreateInvoiceRequest = {
  forId: 3,
  description: 'Drinks',
  reference: 'REF-1',
  transactionIDs: [1, 2],
  amount: { amount: 100, currency: 'EUR', precision: 2 },
};

function stubFetch(handler: (url: URL, request: Request) => Response) {
  const calls: Array<{ method: string; url: URL; body: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      calls.push({ method: request.method, url, body: await request.clone().text() });
      return handler(url, request);
    }),
  );
  return calls;
}

function errorResponse(status: number, code: string) {
  return Response.json({ code, message: code }, { status });
}

function pdfResponse() {
  return new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } });
}

function twoPages(url: URL) {
  const skip = Number(url.searchParams.get('skip') ?? '0');
  return Response.json({
    _pagination: { take: 500, skip, count: 2 },
    records: [{ id: skip + 1 }],
  });
}

function fetchFresh<T>(client: QueryClient, options: unknown): Promise<T> {
  return client.fetchQuery(options as never);
}

function mutate<TVariables>(client: QueryClient, options: object, variables: TVariables) {
  return client.getMutationCache().build(client, options as never).execute(variables as never);
}

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('invoice queries', () => {
  it('sets staleTime 0 and retry false on every query', () => {
    const allOptions = [
      invoicesListOptions({ page: 1 }),
      invoiceDetailOptions(1),
      eligibleInvoiceTransactionsOptions({ forId: 1, fromDate: '2026-01-01' }),
      invoiceDriftOptions(),
      invoiceTransactionsOptions(1),
      invoiceUserDefaultsOptions(1),
      invoiceAccountsToInvoiceOptions(),
      latestInvoiceOptions(),
      latestInvoiceOptions({ toId: 7, excludeDeleted: true }),
    ];
    for (const options of allOptions) {
      expect(options.staleTime).toBe(0);
      expect(options.retry).toBe(false);
    }
  });

  it('serializes list pagination and filters', async () => {
    const calls = stubFetch(() =>
      Response.json({ _pagination: { take: 20, skip: 20, count: 0 }, records: [] }),
    );
    const options = invoicesListOptions({
      page: 2,
      search: 'bar',
      status: 'SENT',
      toId: 4,
      fromDate: '2026-01-01',
      tillDate: '2026-02-01',
    });
    await new QueryObserver(createSudososQueryClient(), options as never).fetchOptimistic(
      options as never,
    );

    expect(calls[0]!.url.pathname).toBe('/invoices');
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      take: String(INVOICES_PAGE_SIZE),
      skip: '20',
      search: 'bar',
      status: 'SENT',
      toId: '4',
      fromDate: '2026-01-01',
      tillDate: '2026-02-01',
    });
  });

  it('omits an empty search and honours a page size', async () => {
    const calls = stubFetch(() =>
      Response.json({ _pagination: { take: 5, skip: 0, count: 0 }, records: [] }),
    );
    await fetchFresh(createSudososQueryClient(), invoicesListOptions({ page: 1, pageSize: 5, search: '' }));

    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ take: '5', skip: '0' });
  });

  it('asks for the entries of a single invoice', async () => {
    const calls = stubFetch(() => Response.json({ id: 7 }));
    await fetchFresh(createSudososQueryClient(), invoiceDetailOptions(7));

    expect(calls[0]!.url.pathname).toBe('/invoices/7');
    expect(calls[0]!.url.searchParams.get('returnEntries')).toBe('true');
  });

  it.each([
    [
      'eligible transactions',
      eligibleInvoiceTransactionsOptions({ forId: 3, fromDate: '2026-01-01', tillDate: '2026-02-01' }),
      '/invoices/eligible-transactions',
      { forId: '3', fromDate: '2026-01-01', tillDate: '2026-02-01' },
    ],
    ['drift', invoiceDriftOptions(), '/invoices/drift', {}],
    ['invoice transactions', invoiceTransactionsOptions(9), '/transactions', { invoiceId: '9' }],
    [
      'invoice accounts to invoice',
      invoiceAccountsToInvoiceOptions(),
      '/balances/all',
      {
        userTypes: 'INVOICE',
        maxBalance: '-1',
        orderBy: 'amount',
        orderDirection: 'ASC',
        includeDeleted: 'false',
      },
    ],
  ])('collects every page of %s', async (_name, options, pathname, filters) => {
    const calls = stubFetch(twoPages);
    const records = await fetchFresh<Array<{ id: number }>>(createSudososQueryClient(), options);

    expect(records.map((record) => record.id)).toEqual([1, 2]);
    expect(calls.map((call) => call.url.pathname)).toEqual([pathname, pathname]);
    expect(Object.fromEntries(calls[1]!.url.searchParams)).toEqual({
      ...filters,
      take: '500',
      skip: '1',
    });
  });

  it('returns the newest invoice without params or null when empty', async () => {
    const firstCalls = stubFetch(() =>
      Response.json({
        _pagination: { take: 1, skip: 0, count: 2 },
        records: [{ id: 42, currentState: { state: 'SENT' } }],
      }),
    );
    const latest = await fetchFresh(createSudososQueryClient(), latestInvoiceOptions());

    expect(latest).toEqual({ id: 42, currentState: { state: 'SENT' } });
    expect(firstCalls[0]!.url.pathname).toBe('/invoices');
    expect(Object.fromEntries(firstCalls[0]!.url.searchParams)).toEqual({ take: '1', skip: '0' });

    const emptyCalls = stubFetch(() =>
      Response.json({ _pagination: { take: 1, skip: 0, count: 0 }, records: [] }),
    );
    const none = await fetchFresh(createSudososQueryClient(), latestInvoiceOptions());

    expect(none).toBeNull();
    expect(Object.fromEntries(emptyCalls[0]!.url.searchParams)).toEqual({ take: '1', skip: '0' });
  });

  it('skips deleted invoices when excludeDeleted is true', async () => {
    const calls = stubFetch(() =>
      Response.json({
        _pagination: { take: 10, skip: 0, count: 3 },
        records: [
          { id: 12, currentState: { state: 'DELETED' } },
          { id: 11, currentState: { state: 'SENT' } },
          { id: 10, currentState: { state: 'PAID' } },
        ],
      }),
    );
    const latest = await fetchFresh(
      createSudososQueryClient(),
      latestInvoiceOptions({ toId: 7, excludeDeleted: true }),
    );

    expect(latest).toEqual({ id: 11, currentState: { state: 'SENT' } });
    expect(calls[0]!.url.pathname).toBe('/invoices');
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      toId: '7',
      take: '10',
      skip: '0',
    });

    stubFetch(() =>
      Response.json({
        _pagination: { take: 10, skip: 0, count: 2 },
        records: [
          { id: 12, currentState: { state: 'DELETED' } },
          { id: 11, currentState: { state: 'DELETED' } },
        ],
      }),
    );
    const allDeleted = await fetchFresh(
      createSudososQueryClient(),
      latestInvoiceOptions({ toId: 7, excludeDeleted: true }),
    );

    expect(allDeleted).toBeNull();
  });

  it('returns the invoice user defaults', async () => {
    const calls = stubFetch(() => Response.json({ city: 'Eindhoven' }));
    const defaults = await fetchFresh(createSudososQueryClient(), invoiceUserDefaultsOptions(4));

    expect(defaults).toEqual({ city: 'Eindhoven' });
    expect(calls[0]!.url.pathname).toBe('/invoices/users/4');
  });

  it('treats missing invoice user defaults as null', async () => {
    stubFetch(() => errorResponse(404, 'INVOICE_USER_NOT_FOUND'));

    await expect(
      fetchFresh(createSudososQueryClient(), invoiceUserDefaultsOptions(4)),
    ).resolves.toBeNull();
  });

  it.each([
    [404, 'USER_NOT_FOUND'],
    [500, 'INTERNAL_SERVER_ERROR'],
  ])('rejects invoice user defaults on %i %s', async (status, code) => {
    stubFetch(() => errorResponse(status, code));
    const result = fetchFresh(createSudososQueryClient(), invoiceUserDefaultsOptions(4));

    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({ status, details: { code } });
  });
});

describe('invoice PDFs', () => {
  it('posts the draft and resolves a PDF blob', async () => {
    const calls = stubFetch(pdfResponse);
    const blob = await mutate(createSudososQueryClient(), previewInvoicePdfOptions(), draft);

    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/invoices/preview');
    expect(JSON.parse(calls[0]!.body)).toEqual(draft);
    expect(blob).toBeInstanceOf(Blob);
    expect((blob as Blob).type).toBe('application/pdf');
    expect(await (blob as Blob).text()).toBe('%PDF-1.7');
  });

  it('keeps the error code of a failed preview', async () => {
    stubFetch(() => errorResponse(502, 'PDF_SERVICE_FAILED'));
    const result = mutate(createSudososQueryClient(), previewInvoicePdfOptions(), draft);

    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({
      status: 502,
      details: { code: 'PDF_SERVICE_FAILED' },
    });
  });

  it.each([
    [{ id: 5 }, null],
    [{ id: 5, force: false }, null],
    [{ id: 5, force: true }, 'true'],
  ])('downloads %o', async (variables, force) => {
    const calls = stubFetch(pdfResponse);
    const client = createSudososQueryClient();
    const blob = await mutate(client, downloadInvoicePdfOptions(client), variables);

    expect(blob).toBeInstanceOf(Blob);
    expect(calls[0]!.url.pathname).toBe('/invoices/5/pdf/download');
    expect(calls[0]!.url.searchParams.get('force')).toBe(force);
  });

  it('invalidates the invoice only after a regenerating download', async () => {
    stubFetch(pdfResponse);
    const client = createSudososQueryClient();
    const own = getSingleInvoiceQueryKey({ path: { id: 5 }, query: { returnEntries: true } });
    const other = getSingleInvoiceQueryKey({ path: { id: 6 }, query: { returnEntries: true } });
    client.setQueryData(own, {} as never);
    client.setQueryData(other, {} as never);

    await mutate(client, downloadInvoicePdfOptions(client), { id: 5 });
    expect(client.getQueryState(own)?.isInvalidated).toBe(false);

    await mutate(client, downloadInvoicePdfOptions(client), { id: 5, force: true });
    expect(client.getQueryState(own)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  });
});

describe('invoice mutations', () => {
  const path = { id: 3 };
  const affectedKeys: QueryKey[] = [
    getAllInvoicesQueryKey({ query: { take: 20 } }),
    latestInvoiceOptions().queryKey,
    latestInvoiceOptions({ toId: 7, excludeDeleted: true }).queryKey,
    getSingleInvoiceQueryKey({ path, query: { returnEntries: true } }),
    getInvoiceDriftQueryKey(),
    invoiceDriftOptions().queryKey,
    getEligibleTransactionsQueryKey({ query: { forId: 3, fromDate: '2026-01-01' } }),
    eligibleInvoiceTransactionsOptions({ forId: 3, fromDate: '2026-01-01' }).queryKey,
    getAllTransactionsQueryKey(),
    invoiceTransactionsOptions(3).queryKey,
    getSingleTransactionQueryKey({ path }),
    getTransactionInvoicesQueryKey({ path }),
    getBalancesQueryKey(),
    getBalanceIdQueryKey({ path }),
    getAllBalanceQueryKey(),
    invoiceAccountsToInvoiceOptions().queryKey,
    calculateTotalBalancesQueryKey({ query: { date: '2026-01-01' } }),
    getUsersFinancialMutationsQueryKey({ path }),
    getUsersFinancialMutationsInfiniteQueryKey({ path }),
    getAllTransfersQueryKey(),
    getSingleTransferQueryKey({ path }),
    getUsersTransfersQueryKey({ path }),
    getTransferSummaryQueryKey(),
    getTransferAggregateQueryKey(),
    calculateFinesQueryKey({ query: { userTypes: ['MEMBER'], referenceDates: ['2026-01-01'] } }),
    getAllUsersQueryKey(),
  ];

  it.each([
    ['create', createInvoiceOptions, { body: draft }, 'POST', '/invoices'],
    [
      'update',
      (client: QueryClient) => updateInvoiceOptions(client, 3),
      { path, body: { state: 'SENT' } },
      'PATCH',
      '/invoices/3',
    ],
    [
      'delete',
      (client: QueryClient) => deleteInvoiceOptions(client, 3),
      { path },
      'DELETE',
      '/invoices/3',
    ],
  ])('%s invalidates everything it moves', async (_name, factory, variables, method, pathname) => {
    const calls = stubFetch(() => Response.json({ id: 3 }));
    const client = createSudososQueryClient();
    const unrelated = getAllProductsQueryKey();
    for (const queryKey of [...affectedKeys, unrelated]) client.setQueryData(queryKey, {});
    const options = factory(client);

    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');
    await mutate(client, options, variables);

    expect(calls[0]).toMatchObject({ method });
    expect(calls[0]!.url.pathname).toBe(pathname);
    const fresh = affectedKeys.filter((key) => !client.getQueryState(key)?.isInvalidated);
    expect(fresh).toEqual([]);
    expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
  });

  it.each([
    [
      'upsert',
      upsertInvoiceUserDefaultsOptions,
      {
        path,
        body: { street: 'a', postalCode: 'b', city: 'c', country: 'd', automatic: false },
      },
      'PUT',
    ],
    ['delete', deleteInvoiceUserDefaultsOptions, { path }, 'DELETE'],
  ])('%s of defaults invalidates only that user', async (_name, factory, variables, method) => {
    const calls = stubFetch(() => Response.json({}));
    const client = createSudososQueryClient();
    const own = getSingleInvoiceUserQueryKey({ path });
    const other = getSingleInvoiceUserQueryKey({ path: { id: 4 } });
    client.setQueryData(own, {} as never);
    client.setQueryData(other, {} as never);
    const options = factory(client, 3);

    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');
    expect(invoiceUserDefaultsOptions(3).queryKey).toEqual(own);
    await mutate(client, options, variables);

    expect(calls[0]).toMatchObject({ method });
    expect(calls[0]!.url.pathname).toBe('/invoices/users/3');
    expect(client.getQueryState(own)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  });
});

describe('invoice hooks', () => {
  it('mounts every hook inside SudososApiProvider without fetching when disabled', () => {
    const calls = stubFetch(() => Response.json({}));
    const container = document.createElement('div');
    const root = createRoot(container);
    function Probe() {
      useInvoicesList({ page: 1 }, false);
      useInvoice(1, false);
      useEligibleInvoiceTransactions({ forId: 1, fromDate: '2026-01-01' }, false);
      useInvoiceDrift(false);
      useInvoiceTransactions(1, false);
      useInvoiceUserDefaults(1, false);
      useInvoiceAccountsToInvoice(false);
      useLatestInvoice(undefined, false);
      useLatestInvoice({ toId: 7, excludeDeleted: true }, false);
      useCreateInvoice();
      useUpdateInvoice(1);
      useDeleteInvoice(1);
      useUpsertInvoiceUserDefaults(1);
      useDeleteInvoiceUserDefaults(1);
      usePreviewInvoicePdf();
      useDownloadInvoicePdf();
      return <div>ok</div>;
    }

    act(() => {
      root.render(
        <SudososApiProvider>
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(container.textContent).toBe('ok');
    expect(
      calls.filter(
        (call) =>
          call.url.pathname.startsWith('/invoices') || call.url.pathname.startsWith('/balances'),
      ),
    ).toEqual([]);
    act(() => {
      root.unmount();
    });
  });
});
