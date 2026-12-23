// @vitest-environment happy-dom
import type {
  BalanceResponse,
  BaseInvoiceResponse,
  InvoiceDriftResponse,
  UserResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { InvoicesDirectoryView } from './InvoicesDirectoryView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  invoicesList: vi.fn(),
  drift: vi.fn(),
  todo: vi.fn(),
  usersList: vi.fn(),
  user: vi.fn(),
  navigate: vi.fn(),
  redirect: vi.fn(),
  refetch: vi.fn(),
  todoRefetch: vi.fn(),
  search: {} as Record<string, unknown>,
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useInvoicesList: (params: unknown, enabled?: boolean) => mocks.invoicesList(params, enabled),
  useInvoiceDrift: (enabled?: boolean) => mocks.drift(enabled),
  useInvoiceAccountsToInvoice: (enabled?: boolean) => mocks.todo(enabled),
  useUsersList: (params: unknown, enabled?: boolean) => mocks.usersList(params, enabled),
  useUser: (id: number, enabled?: boolean) => mocks.user(id, enabled),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
  Navigate: (props: unknown) => {
    mocks.redirect(props);
    return null;
  },
  Link: ({
    to,
    params,
    search,
    children,
    className,
    title,
    onClick,
  }: {
    to: string;
    params?: Record<string, string>;
    search?: Record<string, string>;
    children?: ReactNode;
    className?: string;
    title?: string;
    onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  }) => {
    const resolved = params?.invoiceId
      ? to.replace('$invoiceId', params.invoiceId)
      : params?.userId
        ? to.replace('$userId', params.userId)
        : to;
    const query = search ? `?${new URLSearchParams(search).toString()}` : '';
    return (
      <a
        className={className}
        href={`/backoffice${resolved}${query}`}
        onClick={onClick}
        title={title}
      >
        {children}
      </a>
    );
  },
}));

const i18n = createSudososI18n({ en: { invoices: en }, nl: { invoices: nl } });

function person(id: number, firstName: string, lastName: string) {
  return { id, firstName, lastName };
}

function invoice(
  id: number,
  reference: string,
  cents: number,
  overrides: Partial<BaseInvoiceResponse> = {},
): BaseInvoiceResponse {
  return {
    id,
    reference,
    to: person(40, 'Ada', 'Lovelace'),
    addressee: 'Ada Lovelace',
    attention: '',
    description: `Description ${id}`,
    currentState: { state: 'SENT', createdAt: '2026-03-01T12:00:00.000Z', changedBy: person(1, 'A', 'B') },
    history: [],
    street: '',
    postalCode: '',
    city: '',
    country: '',
    date: '2099-03-01T11:00:00.000Z',
    totalInclVat: { amount: cents, currency: 'EUR', precision: 2 },
    ...overrides,
  };
}

const INVOICES = [invoice(7, 'INV-7', 12345), invoice(8, 'INV-8', 500)];

const TODO_ACCOUNTS: BalanceResponse[] = [
  {
    id: 50,
    firstName: 'Acme',
    lastName: 'Events',
    type: 'INVOICE',
    active: true,
    deleted: false,
    date: '2026-04-15T12:00:00.000Z',
    amount: { amount: -4250, currency: 'EUR', precision: 2 },
    nrFines: 0,
    lastTransactionDate: '2026-04-10T18:00:00.000Z',
  },
  {
    id: 51,
    firstName: 'Globex',
    lastName: 'Corp',
    type: 'INVOICE',
    active: true,
    deleted: false,
    date: '2026-04-15T12:00:00.000Z',
    amount: { amount: -1000, currency: 'EUR', precision: 2 },
    nrFines: 0,
    lastTransactionDate: null,
  },
];

const DRIFT = [
  { invoice: invoice(3, 'OLD-3', 100) },
  { invoice: invoice(4, 'OLD-4', 200) },
] as InvoiceDriftResponse[];

const ACTIVE_USER = { ...person(40, 'Ada', 'Lovelace'), memberId: 7701, deleted: false } as UserResponse;
const DELETED_USER = { ...person(41, 'Adam', 'Gone'), deleted: true } as UserResponse;

let host: HTMLDivElement;
let root: Root;
let permissions: Set<string>;

function render() {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <InvoicesDirectoryView />
      </I18nextProvider>,
    );
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function leave(input: HTMLInputElement) {
  act(() => {
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

function control(labelText: string): HTMLInputElement {
  const label = [...host.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const element = host.querySelector<HTMLInputElement>(`[id="${label?.getAttribute('for')}"]`);
  if (!element) throw new Error(`Control "${labelText}" not found`);
  return element;
}

function queryControl(labelText: string) {
  return [...host.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
}

function button(name: string): HTMLButtonElement | undefined {
  return [...host.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
}

function click(element: Element | undefined | null) {
  if (!element) throw new Error('Nothing to click');
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

function selectState(option: string) {
  const trigger = control('State');
  act(() => {
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
  });
  click(
    [...document.body.querySelectorAll('[role="option"]')].find(
      (candidate) => candidate.textContent?.trim() === option,
    ),
  );
}

function lastListCall() {
  return mocks.invoicesList.mock.lastCall as [Record<string, unknown>, boolean];
}

function listResult(records: readonly BaseInvoiceResponse[], count = records.length) {
  return {
    isError: false,
    isSuccess: true,
    data: { _pagination: { take: 20, skip: 0, count }, records },
    refetch: mocks.refetch,
  };
}

function usersResult(records: readonly UserResponse[]) {
  return {
    data: { _pagination: { take: 10, skip: 0, count: records.length }, records },
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.search = {};
  permissions = new Set(['get:Invoice', 'create:Invoice', 'get:User']);
  mocks.session.mockReturnValue({
    can: (action: string, _relation: string, resource: string) =>
      permissions.has(`${action}:${resource}`),
  });
  mocks.navigate.mockImplementation((options: { to: string; search?: Record<string, unknown> }) => {
    if (options.to !== '/invoices') return;
    mocks.search = JSON.parse(JSON.stringify(options.search ?? {})) as Record<string, unknown>;
    render();
  });
  mocks.invoicesList.mockReturnValue(listResult(INVOICES, 45));
  mocks.drift.mockReturnValue({ data: [] });
  mocks.todo.mockReturnValue({ data: [], isError: false, refetch: mocks.todoRefetch });
  mocks.usersList.mockImplementation((params: { deleted?: boolean }) =>
    usersResult(params.deleted ? [DELETED_USER] : [ACTIVE_USER]),
  );
  mocks.user.mockReturnValue({ data: undefined });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('InvoicesDirectoryView', () => {
  it('lists invoices with recipient, date, state and total', () => {
    render();

    const cells = [...host.querySelectorAll('tbody tr:first-child td')].map((td) => td.textContent);
    expect(cells).toEqual([
      'INV-7',
      'Ada Lovelace',
      'Description 7',
      'Mar 1, 2099',
      'Sent',
      '€\u00a0123,45',
    ]);
    expect(host.querySelector('a[href="/backoffice/invoices/7"]')?.getAttribute('title')).toBe('INV-7');
    expect(host.textContent).toContain('Page 1 of 3 (45 invoices)');
  });

  it('sends search, state and dates to the URL and the request, with till as the next day', () => {
    render();

    setInputValue(control('Search'), 'borrel');
    expect(mocks.search).toEqual({ q: 'borrel' });
    expect(mocks.navigate.mock.lastCall?.[0]).toMatchObject({ replace: true });

    selectState('Paid');
    setInputValue(control('From'), '2026-03-01');
    setInputValue(control('Till'), '2026-03-31');

    expect(mocks.search).toEqual({
      q: 'borrel',
      state: 'PAID',
      from: '2026-03-01',
      till: '2026-03-31',
    });
    expect(lastListCall()[0]).toMatchObject({
      page: 1,
      search: 'borrel',
      status: 'PAID',
      fromDate: '2026-02-28T23:00:00.000Z',
      tillDate: '2026-03-31T22:00:00.000Z',
    });
  });

  it('goes back to the first page when a filter changes', () => {
    mocks.search = { page: '3' };
    render();
    expect(lastListCall()[0]).toMatchObject({ page: 3 });

    selectState('Created');

    expect(mocks.search).toEqual({ state: 'CREATED' });
    expect(lastListCall()[0]).toMatchObject({ page: 1 });
  });

  it('keeps a half typed date on screen and out of the request', () => {
    render();
    const from = control('From');

    for (const value of ['0002-03-01', '0020-03-01', '0202-03-01']) {
      setInputValue(from, value);
      expect(from.value).toBe(value);
    }
    expect(mocks.navigate).not.toHaveBeenCalled();

    setInputValue(from, '2026-03-01');
    expect(mocks.search).toEqual({ from: '2026-03-01' });
  });

  it('keeps the date filter while the field is incomplete and drops it once cleared', () => {
    mocks.search = { from: '2026-03-01' };
    render();
    const from = control('From');
    let badInput = true;
    Object.defineProperty(from, 'validity', { configurable: true, get: () => ({ badInput }) });

    setInputValue(from, '');
    expect(mocks.search).toEqual({ from: '2026-03-01' });

    badInput = false;
    act(() => {
      from.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(mocks.search).toEqual({});
  });

  it('clears every filter and the visible text, keeping the page size', () => {
    mocks.search = { q: 'x', state: 'PAID', toId: '40', page: '2', pageSize: '50' };
    mocks.user.mockReturnValue({ data: ACTIVE_USER });
    render();
    setInputValue(control('From'), '2026-03-01');
    setInputValue(control('Till'), '0002-03-31');

    click(button('Clear filters'));

    expect(mocks.search).toEqual({ pageSize: '50' });
    expect(control('From').value).toBe('');
    expect(control('Till').value).toBe('');
    expect(control('Search').value).toBe('');
    expect(control('Recipient').value).toBe('');
  });

  it('opens an invoice from a row click with a breadcrumb back to the filtered list', () => {
    mocks.search = { state: 'SENT' };
    render();

    click(host.querySelector('tbody tr:first-child td:nth-child(3)'));

    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/invoices/$invoiceId',
      params: { invoiceId: '7' },
      state: {
        breadcrumbTrail: [{ label: 'Invoices', to: '/invoices', search: { state: 'SENT' } }],
      },
    });
  });

  it('shows no drift banner without drift', () => {
    render();
    expect(host.querySelector('[data-testid="invoices-drift"]')).toBeNull();
  });

  it('keeps the drift banner collapsed until opened and links every invoice', () => {
    mocks.drift.mockReturnValue({ data: DRIFT });
    render();

    const toggle = host.querySelector<HTMLButtonElement>('[data-testid="invoices-drift"] button');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(host.textContent).toContain('2 invoices have a total that does not match');
    expect(host.querySelector('a[href="/backoffice/invoices/3"]')).toBeNull();

    click(toggle);

    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('a[href="/backoffice/invoices/3"]')?.textContent).toBe('OLD-3');
    expect(host.querySelector('a[href="/backoffice/invoices/4"]')?.textContent).toBe('OLD-4');
  });

  it('keeps the list when the drift check fails', () => {
    mocks.drift.mockReturnValue({ data: undefined, isError: true });
    render();

    expect(host.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(host.querySelector('[data-testid="invoices-drift"]')).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('offers New invoice only with the create grant', () => {
    render();
    click(button('New invoice'));
    expect(mocks.navigate.mock.lastCall?.[0]).toMatchObject({ to: '/invoices/new' });

    permissions.delete('create:Invoice');
    render();
    expect(button('New invoice')).toBeUndefined();
  });

  it('finds active and deleted recipients and filters on the chosen one', () => {
    render();

    setInputValue(control('Recipient'), 'Ada');
    const options = [...document.body.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([
      'Ada Lovelacem7701',
      'Adam GoneE41 · Deleted',
    ]);
    expect(mocks.usersList).toHaveBeenCalledWith({ page: 1, pageSize: 10, search: 'Ada' }, true);
    expect(mocks.usersList).toHaveBeenCalledWith(
      { page: 1, pageSize: 10, search: 'Ada', deleted: true },
      true,
    );

    click(options[1]);

    expect(mocks.search).toEqual({ toId: '41' });
    expect(control('Recipient').value).toBe('Adam Gone');
  });

  it('shows the chosen recipient name after a reload', () => {
    mocks.search = { toId: '41' };
    mocks.user.mockReturnValue({ data: DELETED_USER });
    render();

    expect(control('Recipient').value).toBe('Adam Gone');
    expect(mocks.user).toHaveBeenCalledWith(41, true);
  });

  it('drops the recipient filter as soon as another name is typed', () => {
    mocks.search = { toId: '41' };
    mocks.user.mockReturnValue({ data: DELETED_USER });
    render();

    setInputValue(control('Recipient'), 'Bo');

    expect(mocks.search).toEqual({});
    expect(control('Recipient').value).toBe('Bo');
  });

  it('filters on a recipient from the URL without the lookup grant, and can clear it', () => {
    permissions.delete('get:User');
    mocks.search = { toId: '41' };
    render();

    expect(queryControl('Recipient')).toBeUndefined();
    expect(mocks.usersList).not.toHaveBeenCalled();
    expect(mocks.user).not.toHaveBeenCalled();
    expect(lastListCall()[0]).toMatchObject({ toId: 41 });

    click(button('Clear filters'));
    expect(mocks.search).toEqual({});
  });

  it('explains missing get:all and sends no list, drift or user requests', () => {
    permissions.delete('get:Invoice');
    mocks.search = { toId: '41' };
    render();

    expect(host.querySelector('[role="status"]')?.textContent).toContain('cannot view invoices');
    expect(mocks.invoicesList.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
    expect(mocks.drift.mock.calls.every(([enabled]) => enabled === false)).toBe(true);
    expect(mocks.usersList).not.toHaveBeenCalled();
    expect(mocks.user).not.toHaveBeenCalled();
    expect(host.querySelector('table')).toBeNull();
    expect(button('New invoice')).toBeDefined();
  });

  it('keeps the filters and offers retry when the list fails', () => {
    mocks.invoicesList.mockReturnValue({
      isError: true,
      isSuccess: false,
      data: undefined,
      refetch: mocks.refetch,
    });
    render();

    expect(control('Search')).toBeDefined();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not load invoices');
    click(button('Try again'));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it('moves a page past the end to the last page without adding history', () => {
    mocks.search = { state: 'PAID', page: '99' };
    mocks.invoicesList.mockReturnValue(listResult([], 45));
    render();

    expect(mocks.redirect).toHaveBeenLastCalledWith({
      to: '/invoices',
      search: expect.objectContaining({ state: 'PAID', page: '3' }),
      replace: true,
    });
    expect(host.textContent).not.toContain('No invoices');
    expect(host.querySelector('[data-testid="invoices-loading-table"]')).not.toBeNull();
  });

  it('does not redirect from the last page or an empty list', () => {
    mocks.search = { page: '3' };
    mocks.invoicesList.mockReturnValue(listResult(INVOICES, 42));
    render();
    mocks.invoicesList.mockReturnValue(listResult([], 0));
    mocks.search = {};
    render();

    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('shows the recipient id until the name is known', () => {
    mocks.search = { toId: '41' };
    mocks.user.mockReturnValue({ data: undefined });
    render();
    expect(control('Recipient').value).toBe('#41');

    mocks.user.mockReturnValue({ data: DELETED_USER });
    render();
    expect(control('Recipient').value).toBe('Adam Gone');
  });

  it('counts a single invoice in the singular in both languages', async () => {
    mocks.invoicesList.mockReturnValue(listResult([INVOICES[0]!]));
    render();
    expect(host.textContent).toContain('Page 1 of 1 (1 invoice)');

    await act(() => i18n.changeLanguage('nl'));
    expect(host.textContent).toContain('Pagina 1 van 1 (1 factuur)');
    await act(() => i18n.changeLanguage('en'));
  });

  it('falls back to the applied day when an implausible one is left behind', () => {
    render();
    const till = control('Till');
    setInputValue(till, '1850-03-31');
    leave(till);
    expect(till.value).toBe('');

    setInputValue(till, '2026-03-31');
    setInputValue(till, '1850-03-31');
    leave(till);
    expect(till.value).toBe('2026-03-31');
    expect(mocks.search).toEqual({ till: '2026-03-31' });
  });

  it('keeps the rows on screen when a background refetch fails', () => {
    mocks.invoicesList.mockReturnValue({ ...listResult(INVOICES), isError: true, isSuccess: false });
    render();

    expect(host.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows an Overdue badge only on SENT invoices past their due date', () => {
    mocks.invoicesList.mockReturnValue(
      listResult([
        invoice(1, 'OVERDUE-1', 1000, { date: '2026-01-01T11:00:00.000Z' }),
        invoice(2, 'FUTURE-2', 1000, { date: '2099-03-01T11:00:00.000Z' }),
        invoice(3, 'PAID-3', 1000, {
          date: '2026-01-01T11:00:00.000Z',
          currentState: {
            state: 'PAID',
            createdAt: '2026-01-02T12:00:00.000Z',
            changedBy: person(1, 'A', 'B'),
          },
        }),
      ]),
    );
    render();

    const rows = [...host.querySelectorAll('tbody tr')];
    expect(rows[0]!.querySelector('[data-testid="invoice-overdue-badge"]')?.textContent).toBe(
      'Overdue',
    );
    expect(rows[1]!.querySelector('[data-testid="invoice-overdue-badge"]')).toBeNull();
    expect(rows[2]!.querySelector('[data-testid="invoice-overdue-badge"]')).toBeNull();
  });

  it('hides the To invoice tab and disables its query without Balance:get:all', () => {
    mocks.search = { tab: 'todo' };
    render();

    expect(host.querySelector('[data-testid="invoices-directory-tabs"]')).toBeNull();
    expect(mocks.todo.mock.calls.every(([enabled]) => enabled === false)).toBe(true);
    expect(host.querySelector('[data-testid="invoices-directory-card"]')).not.toBeNull();
  });

  it('renders the To invoice tab with count badge, links, balances and deep-link action', () => {
    permissions.add('get:Balance');
    mocks.todo.mockReturnValue({
      data: TODO_ACCOUNTS,
      isError: false,
      refetch: mocks.todoRefetch,
    });
    render();

    expect(mocks.todo).toHaveBeenLastCalledWith(true);
    const tabs = [...host.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs.map((tab) => tab.textContent)).toEqual(['All invoices', 'To invoice2']);

    act(() => {
      tabs[1]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(mocks.search).toEqual({ tab: 'todo' });

    const rows = [...host.querySelectorAll('[data-testid="to-invoice-card"] tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector('a[href="/backoffice/users/50?tab=invoicing"]')?.textContent).toBe(
      'Acme Events',
    );
    expect(rows[0]!.textContent).toContain('Apr 10, 2026');
    expect(rows[0]!.textContent).toContain('42,50');
    expect(rows[1]!.textContent).toContain('-');

    const createButtons = [...host.querySelectorAll<HTMLButtonElement>('tbody button')];
    click(createButtons[0]);
    expect(mocks.navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: '/invoices/new',
        search: { recipientId: '50', from: 'todo' },
      }),
    );
  });

  it('shows plain account names on To invoice without user lookup and offers retry on failure', () => {
    permissions.add('get:Balance');
    permissions.delete('get:User');
    mocks.search = { tab: 'todo' };
    mocks.todo.mockReturnValue({
      data: TODO_ACCOUNTS,
      isError: false,
      refetch: mocks.todoRefetch,
    });
    render();

    expect(host.querySelector('a[href*="/users/50"]')).toBeNull();
    expect(host.textContent).toContain('Acme Events');

    mocks.todo.mockReturnValue({
      data: undefined,
      isError: true,
      refetch: mocks.todoRefetch,
    });
    render();

    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load accounts to invoice.',
    );
    click(button('Try again'));
    expect(mocks.todoRefetch).toHaveBeenCalledTimes(1);
  });
});
