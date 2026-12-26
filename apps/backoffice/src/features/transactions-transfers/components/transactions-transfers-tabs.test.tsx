// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TransactionsTabContent } from './TransactionsTabContent';
import { TransfersTabContent } from './TransfersTabContent';
import { EMPTY_SUMMARY, SAMPLE_SUMMARY, SAMPLE_TRANSACTIONS, SAMPLE_TRANSFERS } from './story-fixtures';

const apiMocks = vi.hoisted(() => ({
  useAccountLookup: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useAccountLookup: apiMocks.useAccountLookup,
  };
});

const i18n = createSudososI18n({
  en: { 'transactions-transfers': en },
  nl: { 'transactions-transfers': nl },
});

const USERS = [
  { id: 1, firstName: 'Anna', lastName: 'Alpha', type: 'MEMBER', deleted: false },
  { id: 2, firstName: 'Bram', lastName: 'Beta', type: 'MEMBER', deleted: false },
  { id: 3, firstName: 'Carla', lastName: 'Gamma', type: 'LOCAL_USER', deleted: false },
  { id: 10, firstName: 'BAC', lastName: '', type: 'ORGAN', deleted: false },
];

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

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

async function pickAccount(label: string, optionText: string) {
  const input = inputByLabel(label);
  await act(async () => input.click());
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) =>
    candidate.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`No account option ${optionText}`);
  await act(async () => option.click());
}

async function chooseSelect(trigger: HTMLElement, optionText: string) {
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) =>
    candidate.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`No select option ${optionText}`);
  await act(async () => option.click());
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  apiMocks.useAccountLookup.mockReturnValue({
    isError: false,
    isPending: false,
    isSuccess: true,
    data: { _pagination: { count: USERS.length }, records: USERS },
    refetch: vi.fn(),
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

async function render(element: ReactNode) {
  const rootRoute = createRootRoute();
  const route = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <>{element}</>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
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

function transactionProps(overrides: Partial<Parameters<typeof TransactionsTabContent>[0]> = {}) {
  const onSearchChange = vi.fn();
  return {
    onSearchChange,
    props: {
      canListPos: true,
      canListProducts: true,
      canListUsers: true,
      onClearFilters: vi.fn(),
      onRetry: vi.fn(),
      onSearchChange,
      onSelectTransaction: vi.fn(),
      organMode: false,
      organs: [],
      posOptions: [{ id: 5, name: 'Bar' }],
      productOptions: [{ id: 50, name: 'Cola' }],
      search: { page: 2, pageSize: 20 as const },
      selectedOrganId: undefined,
      state: 'loaded' as const,
      totalCount: 60,
      transactions: SAMPLE_TRANSACTIONS,
      ...overrides,
    },
  };
}

describe('TransactionsTabContent', () => {
  it('renders filters, pagination, rows, and all filter callbacks', async () => {
    const { props, onSearchChange } = transactionProps({
      search: { page: 2, pageSize: 20 as const, buyer: 1, id: 4, since: '2026-12-21', until: '2026-12-22' },
    });
    await render(<TransactionsTabContent {...props} />);
    expect(document.body.textContent).toContain('Page 2 of 3 (60 total)');
    expect(buttonByText('Previous').disabled).toBe(false);
    expect(buttonByText('Next').disabled).toBe(false);
    await act(async () => buttonByText('Previous').click());
    expect(onSearchChange).toHaveBeenLastCalledWith({ page: 1 });
    await act(async () => buttonByText('Next').click());
    expect(onSearchChange).toHaveBeenLastCalledWith({ page: 3 });

    expect(inputByLabel('From').value).toBe('21/12/2026');
    expect(inputByLabel('Until').value).toBe('22/12/2026');
    await act(async () => setInputValue(inputByLabel('From'), '20/12/2026'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ since: '2026-12-20', page: 1 });
    await act(async () => setInputValue(inputByLabel('Until'), '23/12/2026'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ until: '2026-12-23', page: 1 });
    const number = inputByLabel('Transaction number');
    await act(async () => setInputValue(number, '7'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ id: 7, page: 1 });
    await act(async () => setInputValue(number, 'abc'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ id: undefined, page: 1 });

    await pickAccount('Buyer', 'Anna Alpha');
    expect(onSearchChange).toHaveBeenLastCalledWith({ buyer: 1, page: 1 });
    await pickAccount('Seller', 'Carla Gamma');
    expect(onSearchChange).toHaveBeenLastCalledWith({ seller: 3, page: 1 });
    await pickAccount('Cashier', 'Bram Beta');
    expect(onSearchChange).toHaveBeenLastCalledWith({ cashier: 2, page: 1 });
    await chooseSelect(document.querySelector('[id$="-pos"]')!, 'Bar');
    expect(onSearchChange).toHaveBeenLastCalledWith({ pos: 5, page: 1 });
    await chooseSelect(document.querySelector('[id$="-product"]')!, 'Cola');
    expect(onSearchChange).toHaveBeenLastCalledWith({ product: 50, page: 1 });
    await act(async () => buttonByText('Clear filters').click());
    expect(props.onClearFilters).toHaveBeenCalledTimes(1);
    expect(buttonByText('Clear filters').disabled).toBe(false);
    await render(<TransactionsTabContent {...props} search={{ ...props.search, pos: 5, product: 50 }} />);
    await chooseSelect(document.querySelector('[id$="-pos"]')!, 'All points of sale');
    expect(onSearchChange).toHaveBeenLastCalledWith({ pos: undefined, page: 1 });
    await chooseSelect(document.querySelector('[id$="-product"]')!, 'All products');
    expect(onSearchChange).toHaveBeenLastCalledWith({ product: undefined, page: 1 });

    const row = document.querySelector('tbody tr');
    await act(async () => (row as HTMLElement).click());
    expect(props.onSelectTransaction).toHaveBeenCalled();
  });

  it('shows organ mode, loading, error, empty, and read-only row states', async () => {
    const { props } = transactionProps({
      canListUsers: false,
      canListPos: false,
      canListProducts: false,
      organMode: true,
      organs: [
        { id: 10, name: 'BAC' },
        { id: 11, name: 'Cie' },
      ],
      selectedOrganId: 10,
      search: { page: 1, pageSize: 20 as const },
      totalCount: 10,
      onSelectTransaction: undefined,
    });
    await render(<TransactionsTabContent {...props} />);
    expect(document.body.textContent).toContain('Organ');
    expect(document.body.textContent).toContain('Share');
    expect([...document.querySelectorAll('label')].some((label) => label.textContent === 'Buyer')).toBe(false);
    await chooseSelect(document.querySelector('[id$="-organ"]')!, 'Cie');
    expect(props.onSearchChange).toHaveBeenCalledWith({ organ: 11, page: 1 });
    expect(buttonByText('Next').disabled).toBe(true);

    await render(<TransactionsTabContent {...props} state="loading" />);
    expect(document.querySelector('[data-testid="transactions-table-card-loading"]')).not.toBeNull();
    await render(<TransactionsTabContent {...props} state="error" />);
    await act(async () => buttonByText('Try again').click());
    expect(props.onRetry).toHaveBeenCalledTimes(1);
    await render(<TransactionsTabContent {...props} state="loaded" transactions={[]} />);
    expect(document.body.textContent).toContain('No transactions found');
  });
});

function transferProps(overrides: Partial<Parameters<typeof TransfersTabContent>[0]> = {}) {
  const onSearchChange = vi.fn();
  return {
    onSearchChange,
    props: {
      canListUsers: true,
      onClearFilters: vi.fn(),
      onRetry: vi.fn(),
      onRetrySummary: vi.fn(),
      onSearchChange,
      onSelectTransfer: vi.fn(),
      search: { page: 2, pageSize: 20 as const },
      state: 'loaded' as const,
      summary: SAMPLE_SUMMARY,
      summaryState: 'loaded' as const,
      totalCount: 60,
      transfers: SAMPLE_TRANSFERS,
      ...overrides,
    },
  };
}

describe('TransfersTabContent', () => {
  it('filters per category, shows compact aggregates, and handles filters and pagination', async () => {
    const { props, onSearchChange } = transferProps({
      search: {
        page: 2,
        pageSize: 20 as const,
        category: 'deposit',
        from: 1,
        to: 2,
        since: '2026-11-01',
        until: '2026-11-30',
      },
    });
    await render(<TransfersTabContent {...props} />);
    const categoryFilter = document.querySelector('[data-testid="transfers-category-filter"]')!;
    expect(buttonByText(/Deposits/, categoryFilter).getAttribute('aria-pressed')).toBe('true');
    expect(buttonByText(/Deposits/, categoryFilter).textContent?.trim()).toBe('Deposits');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('2 transfers');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('€27.50');

    const selectTransfer = (transferId: number) =>
      document.querySelector<HTMLInputElement>(`input[aria-label="Select transfer #${transferId}"]`)!;
    const selectAll = () =>
      document.querySelector<HTMLInputElement>('input[aria-label="Select all transfers on this page"]')!;
    await act(async () => selectTransfer(201).click());
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('Selected volume');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('1 transfer');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('€20.00');
    expect(selectAll().indeterminate).toBe(true);
    await act(async () => selectTransfer(202).click());
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('2 transfers');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('€25.00');
    await act(async () => buttonByText('Clear selection').click());
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('Total volume');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('€27.50');
    await act(async () => selectAll().click());
    expect(selectAll().checked).toBe(true);
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('8 transfers');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('€57.00');
    await act(async () => selectAll().click());
    expect(selectAll().checked).toBe(false);
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('Total volume');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('€27.50');

    await act(async () => buttonByText(/Fines/, categoryFilter).click());
    expect(onSearchChange).toHaveBeenLastCalledWith({ category: 'fine', page: 1 });
    await act(async () => buttonByText(/All categories/, categoryFilter).click());
    expect(onSearchChange).toHaveBeenLastCalledWith({ category: undefined, page: 1 });

    expect(inputByLabel('From').value).toBe('01/11/2026');
    expect(inputByLabel('Until').value).toBe('30/11/2026');
    await act(async () => setInputValue(inputByLabel('From'), '02/11/2026'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ since: '2026-11-02', page: 1 });
    await act(async () => setInputValue(inputByLabel('Until'), '15/11/2026'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ until: '2026-11-15', page: 1 });
    await pickAccount('From account', 'Anna Alpha');
    expect(onSearchChange).toHaveBeenLastCalledWith({ from: 1, page: 1 });
    await pickAccount('To account', 'Bram Beta');
    expect(onSearchChange).toHaveBeenLastCalledWith({ to: 2, page: 1 });

    await act(async () => buttonByText('Previous').click());
    expect(onSearchChange).toHaveBeenLastCalledWith({ page: 1 });
    await act(async () => buttonByText('Next').click());
    expect(onSearchChange).toHaveBeenLastCalledWith({ page: 3 });
    await act(async () => buttonByText('Clear filters').click());
    expect(props.onClearFilters).toHaveBeenCalledTimes(1);
    const row = document.querySelector('[data-testid="transfers-table-card"] tbody tr');
    await act(async () => (row as HTMLElement).click());
    expect(props.onSelectTransfer).toHaveBeenCalled();
  });

  it('shows aggregate loading/error and list loading/error/empty states', async () => {
    const { props } = transferProps();
    await render(
      <TransfersTabContent
        {...props}
        canListUsers={false}
        summary={undefined}
        summaryState="loading"
        state="loading"
      />,
    );
    expect(document.querySelector('[data-testid="transfers-summary-loading"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="transfers-table-card-loading"]')).not.toBeNull();
    await render(
      <TransfersTabContent {...props} canListUsers={false} summary={undefined} summaryState="error" state="error" />,
    );
    const retries = [...document.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Try again',
    );
    await act(async () => retries[0]!.click());
    await act(async () => retries[1]!.click());
    expect(props.onRetrySummary).toHaveBeenCalledTimes(1);
    expect(props.onRetry).toHaveBeenCalledTimes(1);
    await render(
      <TransfersTabContent
        {...props}
        onSelectTransfer={undefined}
        search={{ page: 1, pageSize: 20 as const }}
        state="loaded"
        summary={EMPTY_SUMMARY}
        summaryState="loaded"
        totalCount={0}
        transfers={[]}
      />,
    );
    expect(document.body.textContent).toContain('No transfers found');
    expect(document.querySelector('[data-testid="transfers-summary-line"]')?.textContent).toContain('0 transfers');
    await render(
      <TransfersTabContent
        {...props}
        summary={undefined}
        summaryState="loaded"
        onSelectTransfer={undefined}
        search={{ page: 1, pageSize: 20 as const }}
        state="loaded"
        transfers={SAMPLE_TRANSFERS}
      />,
    );
    expect(document.querySelector('[data-testid="transfers-summary-error"]')).not.toBeNull();
    const row = document.querySelector('[data-testid="transfers-table-card"] tbody tr td');
    await act(async () => (row as HTMLElement).click());
    expect(document.body.textContent).toContain('Payout requests');
  });
});
