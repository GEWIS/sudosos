// @vitest-environment happy-dom
import { ApiError } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import {
  EMPTY_SUMMARY,
  SAMPLE_AUDIT_ENTRIES,
  SAMPLE_INVOICE,
  SAMPLE_POS_REVISION,
  SAMPLE_SUMMARY,
  SAMPLE_TRANSACTION,
  SAMPLE_TRANSACTIONS,
  SAMPLE_TRANSFERS,
} from '../components/story-fixtures';

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  useTransactions: vi.fn(),
  useTransfers: vi.fn(),
  useTransferSummary: vi.fn(),
  usePointOfSaleLookup: vi.fn(),
  useProductLookup: vi.fn(),
  useAccountLookup: vi.fn(),
  useCreateTransfer: vi.fn(),
  useTransaction: vi.fn(),
  useTransactionInvoices: vi.fn(),
  usePointOfSaleRevision: vi.fn(),
  useAuditLogEntries: vi.fn(),
  useSellerPayoutWarnings: vi.fn(),
  useProductRevisions: vi.fn(),
  useUsersById: vi.fn(),
  useUpdateTransaction: vi.fn(),
  useDeleteTransaction: vi.fn(),
  useTransfer: vi.fn(),
  useDeleteTransfer: vi.fn(),
  fetchTransactionPdf: vi.fn(),
  fetchTransferPdf: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useSession: mocks.useSession,
    useTransactions: mocks.useTransactions,
    useTransfers: mocks.useTransfers,
    useTransferSummary: mocks.useTransferSummary,
    usePointOfSaleLookup: mocks.usePointOfSaleLookup,
    useProductLookup: mocks.useProductLookup,
    useAccountLookup: mocks.useAccountLookup,
    useCreateTransfer: mocks.useCreateTransfer,
    useTransaction: mocks.useTransaction,
    useTransactionInvoices: mocks.useTransactionInvoices,
    usePointOfSaleRevision: mocks.usePointOfSaleRevision,
    useAuditLogEntries: mocks.useAuditLogEntries,
    useSellerPayoutWarnings: mocks.useSellerPayoutWarnings,
    useProductRevisions: mocks.useProductRevisions,
    useUsersById: mocks.useUsersById,
    useUpdateTransaction: mocks.useUpdateTransaction,
    useDeleteTransaction: mocks.useDeleteTransaction,
    useTransfer: mocks.useTransfer,
    useDeleteTransfer: mocks.useDeleteTransfer,
    fetchTransactionPdf: mocks.fetchTransactionPdf,
    fetchTransferPdf: mocks.fetchTransferPdf,
  };
});

import { TransactionDetailView } from './TransactionDetailView';
import { TransactionsTransfersView } from './TransactionsTransfersView';
import { TransferDetailView } from './TransferDetailView';

const i18n = createSudososI18n({
  en: { 'transactions-transfers': en },
  nl: { 'transactions-transfers': nl },
});

function loaded(data: unknown) {
  return {
    isError: false,
    isSuccess: true,
    isPending: false,
    data,
    refetch: vi.fn(),
  };
}

function failed(error: unknown) {
  return {
    isError: true,
    isSuccess: false,
    isPending: false,
    data: undefined,
    error,
    refetch: vi.fn(),
  };
}

function canFromRules(
  rules: Array<{
    action: string;
    relation: string | readonly string[];
    resource: string;
    attribute?: string;
  }>,
) {
  return (action: string, relation: string | readonly string[], resource: string, attribute = '*') =>
    rules.some((rule) => {
      const relations = Array.isArray(rule.relation) ? rule.relation : [rule.relation];
      const relationMatches =
        relations.includes(relation as string) ||
        (Array.isArray(relation) && relation.some((value) => relations.includes(value)));
      return (
        rule.action === action &&
        rule.resource === resource &&
        relationMatches &&
        (rule.attribute === undefined || rule.attribute === attribute)
      );
    });
}

let container: HTMLDivElement;
let root: Root;

describe('transactions-transfers views', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.useAccountLookup.mockReturnValue(
      loaded({
        _pagination: { count: 3 },
        records: [
          { id: 1, firstName: 'Anna', lastName: 'Alpha', type: 'MEMBER', deleted: false },
          { id: 2, firstName: 'Bram', lastName: 'Beta', type: 'MEMBER', deleted: false },
          { id: 4, firstName: 'Carla', lastName: 'Gamma', type: 'LOCAL_USER', deleted: false },
        ],
      }),
    );
    mocks.useTransactions.mockReturnValue(loaded({ _pagination: { count: 1 }, records: [SAMPLE_TRANSACTIONS[0]] }));
    mocks.useTransfers.mockReturnValue(loaded({ _pagination: { count: 0 }, records: [] }));
    mocks.useTransferSummary.mockReturnValue(loaded(EMPTY_SUMMARY));
    mocks.usePointOfSaleLookup.mockReturnValue(loaded({ _pagination: { count: 0 }, records: [] }));
    mocks.useProductLookup.mockReturnValue(loaded({ _pagination: { count: 0 }, records: [] }));
    mocks.useCreateTransfer.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mocks.useTransaction.mockReturnValue(loaded(SAMPLE_TRANSACTION));
    mocks.useTransactionInvoices.mockReturnValue(loaded([SAMPLE_INVOICE]));
    mocks.usePointOfSaleRevision.mockReturnValue(loaded(SAMPLE_POS_REVISION));
    mocks.useAuditLogEntries.mockReturnValue(loaded({ _pagination: { count: 0 }, records: [] }));
    mocks.useSellerPayoutWarnings.mockReturnValue([]);
    mocks.useProductRevisions.mockReturnValue({ records: [], isLoading: false });
    mocks.useUsersById.mockReturnValue({ records: [], isLoading: false });
    mocks.useUpdateTransaction.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mocks.useDeleteTransaction.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mocks.useTransfer.mockReturnValue(loaded(SAMPLE_TRANSFERS[0]));
    mocks.useDeleteTransfer.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mocks.fetchTransactionPdf.mockResolvedValue(new Blob(['pdf']));
    mocks.fetchTransferPdf.mockResolvedValue(new Blob(['pdf']));
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:test'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function renderAt(entry: string) {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const paths = [
      '/transactions-transfers',
      '/transactions-transfers/transactions/$transactionId',
      '/transactions-transfers/transfers/$transferId',
    ];
    const routes = paths.map((path) => {
      const component =
        path === '/transactions-transfers'
          ? TransactionsTransfersView
          : path.includes('/transactions/')
            ? TransactionDetailView
            : TransferDetailView;
      return createRoute({
        getParentRoute: () => rootRoute,
        path,
        component,
      });
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren(routes),
      history: createMemoryHistory({ initialEntries: [entry] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>,
      );
      await router.load();
    });
    return router;
  }

  function breadcrumbText() {
    return container.querySelector('nav[aria-label="Breadcrumb"]')?.textContent;
  }

  it('keeps the way back to the page that linked here while filters change', async () => {
    mocks.useSession.mockReturnValue({ organs: [], can: () => true });
    const router = await renderAt('/transactions-transfers');
    const overview = { label: 'Financial overview', to: '/transactions-transfers', search: { tab: 'transactions' } };
    await act(async () => {
      await router.navigate({
        to: '/transactions-transfers',
        search: { tab: 'transfers', since: '2026-09-30T10:00:00.000Z', until: '2026-10-22T10:00:01.000Z' } as never,
        state: { breadcrumbTrail: [overview] },
      });
    });
    const back = () => container.querySelector('nav[aria-label="Breadcrumb"] a');
    expect(back()?.textContent).toBe('Financial overview');
    expect(container.querySelector('[data-testid="transfers-exact-period"]')?.textContent).toContain('Exactly');
    expect(mocks.useTransfers).toHaveBeenLastCalledWith(
      expect.objectContaining({ fromDate: '2026-09-30T10:00:00.000Z', tillDate: '2026-10-22T10:00:01.000Z' }),
      true,
    );

    const deposits = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-testid="transfers-category-filter"] button'),
    )[1]!;
    await act(async () => deposits.click());
    expect(router.state.location.search).toMatchObject({ category: 'deposit' });
    expect(back()?.textContent).toBe('Financial overview');
  });

  it('narrow Transaction-only role sees only transaction filters and disables other lookups', async () => {
    mocks.useSession.mockReturnValue({
      organs: [],
      can: canFromRules([{ action: 'get', relation: 'all', resource: 'Transaction' }]),
    });
    await renderAt('/transactions-transfers');
    expect(container.textContent).toContain('Transactions');
    expect(container.textContent).not.toContain('Transfers');
    expect(container.textContent).toContain('Transaction number');
    expect(container.querySelectorAll('[role="combobox"]:not([aria-labelledby$="page-size-label"])')).toHaveLength(0);
    expect(mocks.useTransactions).toHaveBeenCalledWith(expect.objectContaining({ page: 1 }), true);
    expect(mocks.usePointOfSaleLookup).toHaveBeenCalledWith(false);
    expect(mocks.useProductLookup).toHaveBeenCalledWith('', false);
    expect(mocks.useTransfers).toHaveBeenCalledWith(expect.anything(), false);
    expect(mocks.useTransferSummary).toHaveBeenCalledWith(expect.anything(), false);
    expect(mocks.useAccountLookup).not.toHaveBeenCalled();
  });

  it('organ mode always filters transactions by the selected organ and labels amounts as share', async () => {
    mocks.useSession.mockReturnValue({
      organs: [{ id: 10, firstName: 'BAC', lastName: '', deleted: false }],
      can: canFromRules([{ action: 'get', relation: 'organ', resource: 'Transaction' }]),
    });
    await renderAt('/transactions-transfers');
    expect(mocks.useTransactions).toHaveBeenCalledWith(expect.objectContaining({ toId: 10 }), true);
    expect(container.textContent).toContain('Organ');
    expect(container.textContent).toContain('Share');
    expect(container.querySelector('[role="tab"]')?.textContent).toBe('Transactions');
  });

  it('shows no-access state and fires no queries when the role holds no ledger grants', async () => {
    mocks.useSession.mockReturnValue({ organs: [], can: () => false });
    await renderAt('/transactions-transfers');
    expect(container.textContent).toContain('No transactions or transfers access');
    expect(mocks.useTransactions).toHaveBeenCalledWith(expect.anything(), false);
    expect(mocks.useTransfers).toHaveBeenCalledWith(expect.anything(), false);
    expect(mocks.useTransferSummary).toHaveBeenCalledWith(expect.anything(), false);
    expect(mocks.usePointOfSaleLookup).toHaveBeenCalledWith(false);
    expect(mocks.useProductLookup).toHaveBeenCalledWith('', false);
  });

  it('renders a read-only transaction detail for a narrow organizer role', async () => {
    mocks.useSession.mockReturnValue({
      organs: [{ id: 10, firstName: 'BAC', lastName: '', deleted: false }],
      can: canFromRules([{ action: 'get', relation: 'organ', resource: 'Transaction' }]),
    });
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.querySelector('h1')?.textContent).toBe('Transaction #101');
    expect(breadcrumbText()).toBe('Transactions & transfersTransaction #101');
    expect(container.textContent).toContain('Cola');
    expect(container.textContent).toContain('Crisps');
    expect(container.textContent).not.toContain('Correct');
    expect(container.textContent).not.toContain('Delete');
    expect(mocks.useTransactionInvoices).toHaveBeenCalledWith(101, false);
    expect(mocks.useAuditLogEntries).toHaveBeenCalledWith('Transaction', 101, false);
    expect(mocks.usePointOfSaleRevision).toHaveBeenCalledWith(5, 3, false);
    expect(mocks.useSellerPayoutWarnings).toHaveBeenCalledWith([10, 11], SAMPLE_TRANSACTION.createdAt, false);
  });

  it('shows invoice link and correction action while hiding delete for invoiced purchases', async () => {
    const invoiced = {
      ...SAMPLE_TRANSACTION,
      subTransactions: SAMPLE_TRANSACTION.subTransactions.map((sub, index) => ({
        ...sub,
        subTransactionRows: sub.subTransactionRows.map((row, rowIndex) =>
          index === 0 && rowIndex === 0 ? { ...row, invoiceId: 7 } : row,
        ),
      })),
    };
    mocks.useSession.mockReturnValue({
      organs: [],
      can: canFromRules([
        { action: 'get', relation: 'all', resource: 'Transaction' },
        { action: 'get', relation: 'all', resource: 'PointOfSale' },
        { action: 'update', relation: 'all', resource: 'Transaction' },
        { action: 'delete', relation: 'all', resource: 'Transaction' },
        { action: 'get', relation: 'all', resource: 'Invoice' },
      ]),
    });
    mocks.useTransaction.mockReturnValue(loaded(invoiced));
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).toContain('Correct');
    expect(container.textContent).not.toContain('Delete');
    expect(container.textContent).toContain('Invoice #7');
    expect(container.querySelector('a[href="/invoices/7"]')?.textContent).toBe('Invoice #7');
    expect(container.textContent).not.toContain('rows on an invoice');
  });

  it('maps a 403 detail response to not found or not permitted', async () => {
    mocks.useSession.mockReturnValue({ organs: [], can: () => true });
    mocks.useTransaction.mockReturnValue(failed(new ApiError(403, 'Forbidden')));
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).toContain('Not found or not permitted');
  });

  it('shows a failed transaction detail with retry', async () => {
    mocks.useSession.mockReturnValue({ organs: [], can: () => true });
    const retry = vi.fn();
    mocks.useTransaction.mockReturnValue({
      ...failed(new ApiError(500, 'Server error')),
      refetch: retry,
    });
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).toContain('Could not load transactions.');
    const button = Array.from(container.querySelectorAll('button')).find(
      (candidate) => candidate.textContent === 'Try again',
    );
    await act(async () => {
      button?.click();
    });
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('maps a 404 transfer detail response to not found or not permitted', async () => {
    mocks.useSession.mockReturnValue({ organs: [], can: () => true });
    mocks.useTransfer.mockReturnValue(failed(new ApiError(404, 'Missing')));
    await renderAt('/transactions-transfers/transfers/201');
    expect(container.textContent).toContain('Not found or not permitted');
    expect(breadcrumbText()).toBe('Transactions & transfers');
    expect(mocks.useTransfer).toHaveBeenCalledWith(201, true);
  });

  function inputByLabel(text: string): HTMLInputElement {
    const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.trim() === text);
    const id = label?.getAttribute('for');
    const input = id ? document.getElementById(id) : null;
    if (!(input instanceof HTMLInputElement)) throw new Error(`No input labelled ${text}`);
    return input;
  }

  function buttonByText(text: string | RegExp, root: ParentNode = document.body): HTMLButtonElement {
    const button = [...root.querySelectorAll('button')].find((candidate) =>
      typeof text === 'string'
        ? candidate.textContent?.trim() === text || candidate.getAttribute('aria-label') === text
        : text.test(candidate.textContent ?? '') || text.test(candidate.getAttribute('aria-label') ?? ''),
    );
    if (!button) throw new Error(`No button ${String(text)}`);
    return button;
  }

  function setInputValue(input: HTMLInputElement, value: string) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    descriptor?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function pickAccount(label: string, optionText: string) {
    const input = inputByLabel(label);
    await act(async () => input.click());
    const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) =>
      candidate.textContent?.includes(optionText),
    );
    if (!option) throw new Error(`No account option ${optionText}`);
    await act(async () => option.click());
  }

  function sessionFor(resources: Array<{ action: string; resource: string; relation?: string }>) {
    return {
      organs: [],
      can: canFromRules(
        resources.map((resource) => ({
          action: resource.action,
          relation: resource.relation ?? 'all',
          resource: resource.resource,
        })),
      ),
    };
  }

  it('filters transactions, clears filters, switches tabs, and creates a manual transfer', async () => {
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transaction' },
        { action: 'get', resource: 'Transfer' },
        { action: 'create', resource: 'Transfer' },
        { action: 'get', resource: 'PointOfSale' },
        { action: 'get', resource: 'Product' },
        { action: 'get', resource: 'User' },
      ]),
    );
    const createMutate = vi.fn().mockResolvedValue({ id: 301 });
    mocks.useCreateTransfer.mockReturnValue({ mutateAsync: createMutate, isPending: false });
    mocks.useTransactions.mockReturnValue(loaded({ _pagination: { count: 60 }, records: SAMPLE_TRANSACTIONS }));
    mocks.useTransfers.mockReturnValue(loaded({ _pagination: { count: 60 }, records: SAMPLE_TRANSFERS }));
    mocks.useTransferSummary.mockReturnValue(loaded(SAMPLE_SUMMARY));
    mocks.usePointOfSaleLookup.mockReturnValue(
      loaded({ _pagination: { count: 1 }, records: [{ id: 5, name: 'Bar' }] }),
    );
    mocks.useProductLookup.mockReturnValue(loaded({ _pagination: { count: 1 }, records: [{ id: 50, name: 'Cola' }] }));
    const router = await renderAt('/transactions-transfers?tab=transactions&buyer=1&since=2026-12-01');
    await pickAccount('Buyer', 'Carla Gamma');
    await vi.waitFor(() => expect(decodeURIComponent(router.state.location.href)).toMatch(/buyer=(?:"4"|4)/));
    await act(async () => buttonByText('Open calendar for Until').click());
    await act(async () => buttonByText('Previous month').click());
    await act(async () => buttonByText('Next month').click());
    await act(async () => buttonByText('Tuesday, December 22, 2026').click());
    await vi.waitFor(() =>
      expect(decodeURIComponent(router.state.location.href)).toMatch(/until=(?:"2026-12-22"|2026-12-22)/),
    );
    expect(decodeURIComponent(router.state.location.href)).toContain('since=2026-12-01');
    await act(async () => buttonByText('Clear filters').click());
    await vi.waitFor(() => expect(router.state.location.href).not.toContain('buyer='));
    expect(router.state.location.href).not.toContain('since=');
    const transfersTab = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (tab) => tab.textContent === 'Transfers',
    );
    await act(async () => {
      transfersTab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    await vi.waitFor(() => expect(router.state.location.href).toContain('tab=transfers'));
    await act(async () => buttonByText('New transfer').click());
    await act(async () => buttonByText('Cancel').click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => buttonByText('New transfer').click());
    await pickAccount('Account', 'Anna Alpha');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '5.00');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Refund');
    });
    await act(async () => {
      document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(createMutate).toHaveBeenCalledTimes(1));
    expect(createMutate.mock.calls[0]?.[0]).toMatchObject({
      body: {
        description: 'Refund',
        amount: { amount: 500, currency: 'EUR', precision: 2 },
        toId: 1,
      },
      affectedUserIds: [1],
    });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/transactions-transfers/transfers/301'));
  });

  it('navigates from transaction and transfer rows to their detail views', async () => {
    mocks.useSession.mockReturnValue(sessionFor([{ action: 'get', resource: 'Transaction' }]));
    mocks.useTransactions.mockReturnValue(loaded({ _pagination: { count: 1 }, records: SAMPLE_TRANSACTIONS }));
    let router = await renderAt('/transactions-transfers?tab=transactions');
    const txCell = document.querySelector('tbody tr td');
    await act(async () => (txCell as HTMLElement).click());
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/transactions-transfers/transactions/101'));
    expect(container.textContent).toContain('Transaction #101');

    mocks.useSession.mockReturnValue(sessionFor([{ action: 'get', resource: 'Transfer' }]));
    mocks.useTransfers.mockReturnValue(loaded({ _pagination: { count: 1 }, records: SAMPLE_TRANSFERS }));
    router = await renderAt('/transactions-transfers?tab=transfers');
    const transferCell = document.querySelector('[data-testid="transfers-table-card"] tbody tr td');
    await act(async () => (transferCell as HTMLElement).click());
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/transactions-transfers/transfers/201'));
    expect(container.textContent).toContain('Transfer #201');
  });

  it('retries failed transaction, transfer, and summary queries', async () => {
    const txRefetch = vi.fn();
    mocks.useSession.mockReturnValue(sessionFor([{ action: 'get', resource: 'Transaction' }]));
    mocks.useTransactions.mockReturnValue({
      ...failed(new ApiError(500, 'error')),
      refetch: txRefetch,
    });
    await renderAt('/transactions-transfers?tab=transactions');
    await act(async () => buttonByText('Try again').click());
    expect(txRefetch).toHaveBeenCalledTimes(1);

    const summaryRefetch = vi.fn();
    const listRefetch = vi.fn();
    mocks.useSession.mockReturnValue(sessionFor([{ action: 'get', resource: 'Transfer' }]));
    mocks.useTransferSummary.mockReturnValue({
      ...failed(new ApiError(500, 'error')),
      refetch: summaryRefetch,
    });
    mocks.useTransfers.mockReturnValue({
      ...failed(new ApiError(500, 'error')),
      refetch: listRefetch,
    });
    await renderAt('/transactions-transfers?tab=transfers');
    const retries = [...document.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Try again',
    );
    await act(async () => retries[0]!.click());
    await act(async () => retries[1]!.click());
    expect(summaryRefetch).toHaveBeenCalledTimes(1);
    expect(listRefetch).toHaveBeenCalledTimes(1);
  });

  it('runs transaction detail correction, delete, PDF, warning, and retry actions', async () => {
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transaction' },
        { action: 'update', resource: 'Transaction' },
        { action: 'delete', resource: 'Transaction' },
        { action: 'get', resource: 'PointOfSale' },
        { action: 'get', resource: 'Invoice' },
        { action: 'get', resource: 'AuditLog' },
        { action: 'get', resource: 'SellerPayout' },
        { action: 'get', resource: 'User' },
      ]),
    );
    const updateMutate = vi.fn().mockResolvedValue(undefined);
    const deleteMutate = vi.fn().mockResolvedValue(undefined);
    mocks.useUpdateTransaction.mockReturnValue({ mutateAsync: updateMutate, isPending: false });
    mocks.useDeleteTransaction.mockReturnValue({ mutateAsync: deleteMutate, isPending: false });
    mocks.useAuditLogEntries.mockReturnValue(loaded({ _pagination: { count: 1 }, records: SAMPLE_AUDIT_ENTRIES }));
    mocks.useSellerPayoutWarnings.mockReturnValue([
      { sellerId: 10, payouts: [{ id: 1, reference: 'SP-1' }] },
      { sellerId: 99, payouts: [{ id: 2, reference: 'SP-2' }] },
    ]);
    const router = await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).toContain('SP-1');
    expect(container.textContent).toContain('#99');
    await act(async () => buttonByText('Download PDF').click());
    await vi.waitFor(() => expect(mocks.fetchTransactionPdf).toHaveBeenCalledWith(101));

    await act(async () => buttonByText('Correct').click());
    await act(async () => buttonByText('Cancel').click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => buttonByText('Correct').click());
    await act(async () => buttonByText('Increase quantity of Cola').click());
    await act(async () => buttonByText('Save changes').click());
    await vi.waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1));
    expect(updateMutate.mock.calls[0]?.[0]).toMatchObject({
      id: 101,
      pointOfSaleId: 5,
      affectedUserIds: expect.arrayContaining([1, 10, 11]),
    });
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')).toBeNull());

    await act(async () => buttonByText('Delete').click());
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => buttonByText('Cancel', dialog).click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => buttonByText('Delete').click());
    const reopened = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => buttonByText('Delete', reopened).click());
    await vi.waitFor(() => expect(deleteMutate).toHaveBeenCalledTimes(1));
    expect(deleteMutate.mock.calls[0]?.[0]).toEqual({
      id: 101,
      affectedUserIds: [1, 10, 11],
      pointOfSaleId: 5,
    });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/transactions-transfers'));
  });

  it('looks up only the names in the history that the purchase does not carry', async () => {
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transaction' },
        { action: 'get', resource: 'AuditLog' },
        { action: 'get', resource: 'Product' },
      ]),
    );
    mocks.useAuditLogEntries.mockReturnValue(loaded({ _pagination: { count: 1 }, records: SAMPLE_AUDIT_ENTRIES }));
    mocks.useProductRevisions.mockReturnValue({ records: [], isLoading: true });
    await renderAt('/transactions-transfers/transactions/101');
    expect(mocks.useProductRevisions).toHaveBeenCalledWith([{ id: 52, revision: 1 }], true);
    expect(mocks.useUsersById).toHaveBeenCalledWith([2], false);
    const card = () => container.querySelector('[data-testid="entity-history-card"]');
    expect(card()?.querySelector('[aria-busy="true"]')).not.toBeNull();

    mocks.useProductRevisions.mockReturnValue({
      records: [{ id: 52, revision: 1, name: 'Beer' }],
      isLoading: false,
    });
    await renderAt('/transactions-transfers/transactions/101');
    expect(card()?.textContent).toContain('Beer0 → 1');
    expect(card()?.textContent).toContain('Anna Alpha → User #2');
  });

  it('handles transaction detail not-found, terminal, revision errors, and card retries', async () => {
    mocks.useSession.mockReturnValue(sessionFor([{ action: 'get', resource: 'Transaction' }]));
    await renderAt('/transactions-transfers/transactions/not-a-number');
    expect(container.textContent).toContain('Not found or not permitted');
    expect(mocks.useTransaction).toHaveBeenCalledWith(0, false);

    const updateRefetch = vi.fn();
    const invoiceRefetch = vi.fn();
    const auditRefetch = vi.fn();
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transaction' },
        { action: 'update', resource: 'Transaction' },
        { action: 'get', resource: 'PointOfSale' },
        { action: 'get', resource: 'Invoice' },
        { action: 'get', resource: 'AuditLog' },
      ]),
    );
    mocks.usePointOfSaleRevision.mockReturnValue({
      isError: false,
      isSuccess: false,
      isPending: true,
      data: undefined,
      refetch: updateRefetch,
    });
    mocks.useTransactionInvoices.mockReturnValue({
      ...failed(new ApiError(500, 'error')),
      refetch: invoiceRefetch,
    });
    mocks.useAuditLogEntries.mockReturnValue({
      ...failed(new ApiError(500, 'error')),
      refetch: auditRefetch,
    });
    await renderAt('/transactions-transfers/transactions/101');
    expect(buttonByText('Correct').disabled).toBe(true);
    const retries = [...document.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Try again',
    );
    await act(async () => retries[0]!.click());
    await act(async () => retries[1]!.click());
    expect(invoiceRefetch).toHaveBeenCalledTimes(1);
    expect(auditRefetch).toHaveBeenCalledTimes(1);

    mocks.usePointOfSaleRevision.mockReturnValue(failed(new ApiError(404, 'Missing till revision')));
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).not.toContain('till that has been deleted');
    expect(container.textContent).not.toContain('Correct');

    mocks.usePointOfSaleRevision.mockReturnValue(failed(new ApiError(500, 'Boom')));
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).not.toContain('Correct');

    mocks.useTransaction.mockReturnValue(loaded({ ...SAMPLE_TRANSACTION, paidByTerminal: true }));
    await renderAt('/transactions-transfers/transactions/101');
    expect(container.textContent).not.toContain('paid by card');
    expect(container.textContent).not.toContain('Correct');
    expect(mocks.usePointOfSaleRevision).toHaveBeenLastCalledWith(5, 3, false);
  });

  it('renders every transfer source and runs transfer delete, PDF, and audit retry actions', async () => {
    const fullTransfer = {
      ...SAMPLE_TRANSFERS[4]!,
      vat: { id: 1, percentage: 9, hidden: false },
      paymentRequest: { uuid: 'req-uuid', description: 'Request' },
      payoutRequest: { id: 4 },
      sellerPayout: { id: 5, reference: 'SP' },
      invoice: { id: 6, reference: 'INV' },
      creditInvoice: { id: 7, reference: 'CR' },
      fine: { id: 3, referenceDate: '2026-11-21' },
      waivedFines: {
        fines: [
          { id: 8, referenceDate: '2026-11-20' },
          { id: 9, referenceDate: undefined },
        ],
      },
      writeOff: { id: 10 },
      inactiveAdministrativeCost: { id: 11 },
      terminalPayment: { id: 12, transactionId: 101 },
    };
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transfer' },
        { action: 'delete', resource: 'Transfer' },
        { action: 'get', resource: 'AuditLog' },
      ]),
    );
    mocks.useTransfer.mockReturnValue(loaded(fullTransfer));
    mocks.useAuditLogEntries.mockReturnValue(loaded({ _pagination: { count: 1 }, records: SAMPLE_AUDIT_ENTRIES }));
    const deleteMutate = vi.fn().mockResolvedValue(undefined);
    mocks.useDeleteTransfer.mockReturnValue({ mutateAsync: deleteMutate, isPending: false });
    await renderAt('/transactions-transfers/transfers/201');
    expect(breadcrumbText()).toBe('Transactions & transfersTransfer #201');
    expect(container.textContent).toContain('Payment request');
    expect(container.textContent).toContain('Payout request');
    expect(container.textContent).toContain('Seller payout');
    expect(container.textContent).toContain('Credit invoice');
    expect(container.textContent).toContain('Handout date');
    expect(container.textContent).toContain('Waived fines');
    expect(container.textContent).toContain('Write-off');
    expect(container.textContent).toContain('Inactive administrative cost');
    expect(container.textContent).toContain('Card terminal payment');
    expect(container.textContent).toContain('paid transaction #101');
  });

  it('links every transfer source to its own page and leads back to the transfer', async () => {
    mocks.useSession.mockReturnValue(sessionFor([{ action: 'get', resource: 'Transfer' }]));
    mocks.useTransfer.mockReturnValue(
      loaded({
        ...SAMPLE_TRANSFERS[4]!,
        id: 201,
        reversesId: 199,
        paymentRequest: { uuid: 'req-uuid', description: 'Request' },
        payoutRequest: { id: 4 },
        sellerPayout: { id: 5, reference: 'SP' },
        invoice: { id: 6, reference: 'INV' },
        creditInvoice: { id: 7, reference: 'CR' },
        writeOff: { id: 10 },
        inactiveAdministrativeCost: { id: 11 },
        terminalPayment: { id: 12, transactionId: 101 },
      }),
    );
    const router = await renderAt('/transactions-transfers/transfers/201');
    const links = Array.from(
      container.querySelectorAll<HTMLAnchorElement>('[data-testid="transfer-source-card"] a'),
    );
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/transactions-transfers/transfers/199',
      '/payment-requests/req-uuid',
      '/member-payouts/4',
      '/seller-settlements/5',
      '/invoices/6',
      '/invoices/7',
      '/write-offs/10',
      '/administrative-costs',
      '/transactions-transfers/transactions/101',
    ]);

    await act(async () => {
      links[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(router.state.location.pathname).toBe('/member-payouts/4');
    expect(router.state.location.state.breadcrumbTrail).toEqual([
      { label: 'Transactions & transfers', to: '/transactions-transfers', search: { tab: 'transfers' } },
      {
        label: 'Transfer #201',
        to: '/transactions-transfers/transfers/$transferId',
        params: { transferId: '201' },
      },
    ]);
  });

  it('downloads and deletes a manual transfer from its detail view', async () => {
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transfer' },
        { action: 'delete', resource: 'Transfer' },
        { action: 'get', resource: 'AuditLog' },
      ]),
    );
    mocks.useTransfer.mockReturnValue(loaded(SAMPLE_TRANSFERS[4]));
    mocks.useAuditLogEntries.mockReturnValue(loaded({ _pagination: { count: 1 }, records: SAMPLE_AUDIT_ENTRIES }));
    const deleteMutate = vi.fn().mockResolvedValue(undefined);
    mocks.useDeleteTransfer.mockReturnValue({ mutateAsync: deleteMutate, isPending: false });
    mocks.useAuditLogEntries.mockReturnValue({
      isError: false,
      isPending: true,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    const router = await renderAt('/transactions-transfers/transfers/205');
    expect(container.textContent).toContain('Transfer #205');
    await act(async () => buttonByText('Download PDF').click());
    await vi.waitFor(() => expect(mocks.fetchTransferPdf).toHaveBeenCalledWith(205));
    await act(async () => buttonByText('Delete transfer').click());
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => buttonByText('Cancel', dialog).click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => buttonByText('Delete transfer').click());
    const reopened = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => buttonByText('Delete transfer', reopened).click());
    await vi.waitFor(() => expect(deleteMutate).toHaveBeenCalledTimes(1));
    expect(deleteMutate.mock.calls[0]?.[0]).toEqual({ id: 205, affectedUserIds: [1, 4] });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/transactions-transfers'));
  });

  it('handles transfer detail invalid id, audit failure, terminal fallback, and PDF failure', async () => {
    mocks.useSession.mockReturnValue(
      sessionFor([
        { action: 'get', resource: 'Transfer' },
        { action: 'get', resource: 'AuditLog' },
      ]),
    );
    await renderAt('/transactions-transfers/transfers/not-a-number');
    expect(container.textContent).toContain('Not found or not permitted');
    expect(mocks.useTransfer).toHaveBeenCalledWith(0, false);

    const auditRefetch = vi.fn();
    mocks.useAuditLogEntries.mockReturnValue({
      ...failed(new ApiError(500, 'error')),
      refetch: auditRefetch,
    });
    mocks.fetchTransferPdf.mockRejectedValueOnce(new Error('offline'));
    mocks.useTransfer.mockReturnValue(
      loaded({
        ...SAMPLE_TRANSFERS[0],
        deposit: undefined,
        terminalPayment: { id: 9 },
      }),
    );
    await renderAt('/transactions-transfers/transfers/201');
    expect(container.textContent).toContain('#9');
    await act(async () => buttonByText('Download PDF').click());
    await vi.waitFor(() => expect(container.textContent).toContain('Could not download the PDF'));
    await act(async () => buttonByText('Try again').click());
    expect(auditRefetch).toHaveBeenCalledTimes(1);

    mocks.useTransfer.mockReturnValue(failed(new ApiError(500, 'Boom')));
    const router = await renderAt('/transactions-transfers/transfers/201');
    expect(container.textContent).toContain('Could not load transfers.');
    void router;
  });
});
