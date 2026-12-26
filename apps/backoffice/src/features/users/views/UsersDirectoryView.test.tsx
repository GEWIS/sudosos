// @vitest-environment happy-dom
import type { UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleBackofficeRouteTree, createBackofficeRouteTrees } from '../../../route-trees';
import { CreateAccountDialog } from '../components/CreateAccountDialog';
import { UsersDirectoryContent } from '../components/UsersDirectoryContent';
import { parseUsersSearch } from '../hooks/users.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';
import { UsersDirectoryView } from './UsersDirectoryView';

vi.mock('./UserDetailView', () => ({
  UserDetailView: () => <div data-testid="user-detail-view" />,
}));

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  usersList: vi.fn(),
  createMutateAsync: vi.fn(),
  updateMutateAsync: vi.fn(),
  createPending: false,
  updatePending: false,
  navigate: vi.fn(),
  search: {} as Record<string, unknown>,
  refetch: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useUsersList: (params: unknown, enabled?: boolean) => mocks.usersList(params, enabled),
  useCreateUser: () => ({
    mutateAsync: mocks.createMutateAsync,
    isPending: mocks.createPending,
  }),
  useUpdateUser: () => ({
    mutateAsync: mocks.updateMutateAsync,
    isPending: mocks.updatePending,
  }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
  Link: ({
    to,
    params,
    children,
    className,
    onClick,
  }: {
    to: string;
    params?: Record<string, string>;
    children?: ReactNode;
    className?: string;
    onClick?: (event: MouseEvent) => void;
  }) => {
    const resolved = params?.userId ? to.replace('$userId', params.userId) : to;
    return (
      <a
        className={className}
        href={`/backoffice${resolved}`}
        onClick={(event) => onClick?.(event as unknown as MouseEvent)}
      >
        {children}
      </a>
    );
  },
}));

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

const SAMPLE_USERS: UserResponse[] = [
  {
    id: 1,
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@gewis.nl',
    type: 'MEMBER',
    memberId: 7701,
    active: true,
    deleted: false,
    ofAge: true,
    canGoIntoDebt: false,
    acceptedToS: 'ACCEPTED',
    expiryDate: '2027-06-15T00:00:00.000Z',
  },
  {
    id: 2,
    firstName: 'Bram',
    lastName: 'Bakker',
    nickname: 'B',
    email: 'bram@sudosos.nl',
    type: 'LOCAL_USER',
    active: false,
    deleted: false,
    ofAge: false,
    canGoIntoDebt: false,
    acceptedToS: 'NOT_ACCEPTED',
    expiryDate: '2027-06-15T00:00:00.000Z',
  },
  {
    id: 3,
    firstName: 'Old',
    lastName: 'User',
    email: 'old@sudosos.nl',
    type: 'LOCAL_USER',
    active: false,
    deleted: true,
    ofAge: true,
    canGoIntoDebt: false,
    acceptedToS: 'ACCEPTED',
  },
];

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function findTriggerByLabel(labelText: string, container: ParentNode = document.body): HTMLButtonElement {
  const label = [...container.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const forId = label?.getAttribute('for');
  if (!forId) {
    throw new Error(`Label "${labelText}" not found`);
  }
  const trigger = container.querySelector<HTMLButtonElement>(`[id="${forId}"]`);
  if (!trigger) {
    throw new Error(`Control for label "${labelText}" not found`);
  }
  return trigger;
}

function selectOptionByLabel(
  labelText: string,
  optionText: string,
  container: ParentNode = document.body,
) {
  const trigger = findTriggerByLabel(labelText, container);
  act(() => {
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
  });
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.trim() === optionText,
  );
  if (!option) {
    throw new Error(`Option "${optionText}" not found for "${labelText}"`);
  }
  act(() => {
    option.click();
  });
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.createPending = false;
  mocks.updatePending = false;
  mocks.search = {};
  mocks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin', lastName: 'User' },
    organs: [],
    can: () => true,
  });
  mocks.usersList.mockReturnValue({
    isPending: false,
    isError: false,
    isSuccess: true,
    data: {
      _pagination: { take: 20, skip: 0, count: SAMPLE_USERS.length },
      records: SAMPLE_USERS,
    },
    refetch: mocks.refetch,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('UsersDirectoryContent', () => {
  it('renders loading skeleton with real static headers and disabled pagination', () => {
    render(
      <UsersDirectoryContent
        canCreate
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={vi.fn()}
        search={parseUsersSearch({})}
        state="loading"
        totalCount={0}
        users={[]}
      />,
    );

    const header = host.querySelector('header');
    expect(header?.querySelector('h1')?.textContent).toBe('Users');
    expect(header?.querySelector('p')).toBeNull();

    const directoryCard = host.querySelector('[data-testid="users-directory-card"]');
    expect(directoryCard?.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('[data-testid="users-directory-card-loading"]')).not.toBeNull();
    const headers = [...host.querySelectorAll('th')].map((th) => th.textContent);
    expect(headers).toEqual(['Name', 'Type', 'GEWIS ID', 'Email', 'Status', 'Expiry']);
    expect(host.querySelectorAll('tbody tr').length).toBe(8);

    const prevButton = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Previous',
    );
    const nextButton = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Next');
    expect(prevButton?.disabled).toBe(true);
    expect(nextButton?.disabled).toBe(true);
  });

  it('renders error alert and invokes onRetry when Try again is clicked', () => {
    const onRetry = vi.fn();
    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={onRetry}
        onSearchChange={vi.fn()}
        search={parseUsersSearch({})}
        state="error"
        totalCount={0}
        users={[]}
      />,
    );

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not load accounts');
    const retry = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    act(() => retry?.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders loaded rows with links for active and deleted users, local-only expiry, and conditional email column', () => {
    const onSelectUser = vi.fn();
    render(
      <UsersDirectoryContent
        canCreate
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={vi.fn()}
        onSelectUser={onSelectUser}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={45}
        users={SAMPLE_USERS}
      />,
    );

    const adaLink = host.querySelector('a[href="/backoffice/users/1"]') as HTMLAnchorElement | null;
    expect(adaLink?.textContent).toBe('Ada Lovelace');
    expect(host.querySelector('a[href="/backoffice/users/2"]')?.textContent).toBe('Bram "B" Bakker');
    expect(host.querySelector('a[href="/backoffice/users/3"]')?.textContent).toBe('Old User');
    expect(host.textContent).toContain('m7701');
    expect(host.textContent).not.toContain('#2');
    expect(host.textContent).toContain('ToS pending');
    expect(host.textContent).toContain('Deleted');
    expect(host.textContent).toContain('Page 1 of 3 (45 total)');

    const rows = [...host.querySelectorAll('tbody tr')];
    const memberExpiryCell = rows[0]?.querySelectorAll('td')[5];
    const localExpiryCell = rows[1]?.querySelectorAll('td')[5];
    expect(memberExpiryCell?.textContent).toBe('');
    expect(localExpiryCell?.textContent).toContain('2027');

    act(() => {
      adaLink?.click();
    });
    expect(onSelectUser).toHaveBeenCalledWith(1);

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail={false}
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={vi.fn()}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={3}
        users={SAMPLE_USERS}
      />,
    );

    const headersWithoutEmail = [...host.querySelectorAll('th')].map((th) => th.textContent);
    expect(headersWithoutEmail).toEqual(['Name', 'Type', 'GEWIS ID', 'Status', 'Expiry']);
    expect(host.textContent).not.toContain('ada@gewis.nl');
  });

  it('opens active and deleted users when clicking anywhere on the row', () => {
    const onSelectUser = vi.fn();

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={vi.fn()}
        onSelectUser={onSelectUser}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={3}
        users={SAMPLE_USERS}
      />,
    );

    const rows = [...host.querySelectorAll('tbody tr')];
    const emailCell = [...(rows[0]?.querySelectorAll('td') ?? [])].find((td) =>
      td.textContent?.includes('ada@gewis.nl'),
    );
    act(() => {
      emailCell?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(onSelectUser).toHaveBeenCalledTimes(1);
    expect(onSelectUser).toHaveBeenCalledWith(1);

    act(() => {
      emailCell?.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }),
      );
    });
    expect(onSelectUser).toHaveBeenCalledTimes(1);

    act(() => {
      rows[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(onSelectUser).toHaveBeenCalledTimes(2);
    expect(onSelectUser).toHaveBeenLastCalledWith(3);
  });

  it('supports changing rows per page and jumping directly to a numbered page', () => {
    const onSearchChange = vi.fn();

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        search={parseUsersSearch({ page: '5' })}
        state="loaded"
        totalCount={200}
        users={SAMPLE_USERS}
      />,
    );

    const page10Button = host.querySelector('button[aria-label="Go to page 10"]') as HTMLButtonElement;
    expect(page10Button).not.toBeNull();
    act(() => page10Button.click());
    expect(onSearchChange).toHaveBeenCalledWith({ page: 10 });

    const currentButton = host.querySelector('button[aria-current="page"]') as HTMLButtonElement;
    act(() => currentButton.click());
    expect(onSearchChange).toHaveBeenCalledTimes(1);

    selectOptionByLabel('Rows per page', '50', host);
    expect(onSearchChange).toHaveBeenCalledWith({ pageSize: 50, page: 1 });
  });

  it('handles search, clear filters, pagination, and create-only mode', () => {
    const onSearchChange = vi.fn();
    const onClearFilters = vi.fn();
    const onOpenCreate = vi.fn();

    render(
      <UsersDirectoryContent
        canCreate
        canList
        canSeeEmail
        onClearFilters={onClearFilters}
        onOpenCreate={onOpenCreate}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        search={parseUsersSearch({ q: 'ada', deleted: 'true', page: '2' })}
        state="loaded"
        totalCount={60}
        users={SAMPLE_USERS}
      />,
    );

    const searchInput = host.querySelector('input[type="search"]') as HTMLInputElement;
    setInputValue(searchInput, 'bram');
    expect(onSearchChange).toHaveBeenCalledWith({ q: 'bram', page: 1 });

    const clearBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Clear filters',
    );
    act(() => clearBtn?.click());
    expect(onClearFilters).toHaveBeenCalledTimes(1);

    const prevBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Previous');
    const nextBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Next');
    act(() => prevBtn?.click());
    expect(onSearchChange).toHaveBeenCalledWith({ page: 1 });
    act(() => nextBtn?.click());
    expect(onSearchChange).toHaveBeenCalledWith({ page: 3 });

    render(
      <UsersDirectoryContent
        canCreate
        canList={false}
        canSeeEmail={false}
        onClearFilters={onClearFilters}
        onOpenCreate={onOpenCreate}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        search={parseUsersSearch({})}
        state="loading"
        totalCount={0}
        users={[]}
      />,
    );

    expect(host.querySelector('[data-testid="users-create-only-card"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="users-directory-card"]')).toBeNull();
    const createButtons = [...host.querySelectorAll('button')].filter((b) =>
      b.textContent?.includes('New account'),
    );
    expect(createButtons.length).toBe(1);
    act(() => createButtons[0]?.click());
    expect(onOpenCreate).toHaveBeenCalledTimes(1);
  });

  it('handles type, status, age selects, deleted switch, empty states, badge fallbacks, modifier clicks, and no-permission view', () => {
    const onSearchChange = vi.fn();
    const onSelectUser = vi.fn();

    render(
      <UsersDirectoryContent
        canCreate
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        onSelectUser={onSelectUser}
        search={parseUsersSearch({ type: 'MEMBER' })}
        state="loaded"
        totalCount={0}
        users={[]}
      />,
    );

    expect(host.textContent).toContain('No accounts match the current filters.');
    expect(
      [
        ...(host.querySelector('[data-testid="users-filters-card"]')?.querySelectorAll('button') ??
          []),
      ].find((b) => b.textContent === 'Clear filters'),
    ).toBeDefined();

    selectOptionByLabel('Type', 'All types', host);
    expect(onSearchChange).toHaveBeenCalledWith({ type: '', page: 1 });

    selectOptionByLabel('Type', 'Organ', host);
    expect(onSearchChange).toHaveBeenCalledWith({ type: 'ORGAN', page: 1 });

    selectOptionByLabel('Status', 'Inactive', host);
    expect(onSearchChange).toHaveBeenCalledWith({ status: 'inactive', page: 1 });

    selectOptionByLabel('Age', '18+', host);
    expect(onSearchChange).toHaveBeenCalledWith({ ofAge: 'true', page: 1 });

    act(() => {
      findTriggerByLabel('Deleted only', host).click();
    });
    expect(onSearchChange).toHaveBeenCalledWith({ deleted: true, page: 1 });

    const edgeUsers: UserResponse[] = [
      {
        id: 10,
        firstName: 'Voucher',
        lastName: 'Guest',
        email: undefined,
        type: 'VOUCHER',
        active: true,
        deleted: false,
        ofAge: true,
        canGoIntoDebt: false,
      },
      {
        id: 11,
        firstName: 'BadDate',
        lastName: 'Local',
        email: '',
        type: 'LOCAL_USER',
        active: false,
        deleted: false,
        ofAge: false,
        canGoIntoDebt: false,
        expiryDate: 'not-a-date',
      },
      {
        id: 12,
        firstName: 'Custom',
        lastName: 'Type',
        email: 'custom@sudosos.nl',
        type: 'LEGACY_CUSTOM' as UserResponse['type'],
        active: true,
        deleted: false,
        ofAge: true,
        canGoIntoDebt: false,
      },
    ];

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        onSelectUser={onSelectUser}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={0}
        users={[]}
      />,
    );
    expect(host.textContent).toContain('No accounts yet.');
    expect(
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Clear filters')?.disabled,
    ).toBe(true);

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        onSelectUser={onSelectUser}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={edgeUsers.length}
        users={edgeUsers}
      />,
    );

    expect(host.textContent).toContain('Voucher (deprecated)');
    expect(host.textContent).toContain('LEGACY_CUSTOM');
    expect(host.textContent).toContain('Inactive');
    expect(host.textContent).toContain('Active');

    const badDateRow = host.querySelectorAll('tbody tr')[1];
    expect(badDateRow?.querySelectorAll('td')[5]?.textContent).toBe('');

    const voucherLink = host.querySelector('a[href="/backoffice/users/10"]') as HTMLAnchorElement;
    act(() => {
      voucherLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    });
    expect(onSelectUser).not.toHaveBeenCalled();

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList
        canSeeEmail={false}
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={edgeUsers.length}
        users={edgeUsers}
      />,
    );
    act(() => {
      (host.querySelector('a[href="/backoffice/users/10"]') as HTMLAnchorElement).click();
    });

    render(
      <UsersDirectoryContent
        canCreate={false}
        canList={false}
        canSeeEmail={false}
        onClearFilters={vi.fn()}
        onOpenCreate={vi.fn()}
        onRetry={vi.fn()}
        onSearchChange={onSearchChange}
        search={parseUsersSearch({})}
        state="loaded"
        totalCount={0}
        users={[]}
      />,
    );
    expect(host.querySelector('[data-testid="users-create-only-card"]')).toBeNull();
    expect(host.querySelector('[data-testid="users-directory-card"]')).toBeNull();
  });
});

describe('CreateAccountDialog', () => {
  it('validates required fields and creates plus activates when canActivate is true', async () => {
    mocks.createMutateAsync.mockResolvedValueOnce({ id: 55, firstName: 'Grace' });
    mocks.updateMutateAsync.mockResolvedValueOnce({ id: 55, active: true });
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();

    render(
      <CreateAccountDialog
        canActivate
        onCreated={onCreated}
        onOpenChange={onOpenChange}
        open
      />,
    );

    const form = document.body.querySelector('form') as HTMLFormElement;
    expect(form).not.toBeNull();
    expect(document.body.textContent).toContain('18-month expiry date');

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();
    expect(document.body.textContent).toContain('Enter a first name.');
    expect(document.body.textContent).toContain('Enter an email address.');
    expect(mocks.createMutateAsync).not.toHaveBeenCalled();

    const firstName = document.body.querySelector('input[name="firstName"]') as HTMLInputElement;
    const lastName = document.body.querySelector('input[name="lastName"]') as HTMLInputElement;
    const email = document.body.querySelector('input[name="email"]') as HTMLInputElement;
    setInputValue(firstName, 'Grace');
    setInputValue(lastName, 'Hopper');
    setInputValue(email, 'grace@sudosos.nl');

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(mocks.createMutateAsync).toHaveBeenCalledWith({
      body: {
        type: 'LOCAL_USER',
        firstName: 'Grace',
        lastName: 'Hopper',
        nickname: undefined,
        email: 'grace@sudosos.nl',
        ofAge: false,
        canGoIntoDebt: false,
      },
    });
    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 55 },
      body: { active: true },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCreated).toHaveBeenCalledWith(55, { activationFailed: false });
  });

  it('closes and reports activationFailed when POST succeeds but PATCH fails', async () => {
    mocks.createMutateAsync.mockResolvedValueOnce({ id: 77, firstName: 'Linus' });
    mocks.updateMutateAsync.mockRejectedValueOnce(new Error('patch failed'));
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();

    render(
      <CreateAccountDialog
        canActivate
        onCreated={onCreated}
        onOpenChange={onOpenChange}
        open
      />,
    );

    setInputValue(
      document.body.querySelector('input[name="firstName"]') as HTMLInputElement,
      'Linus',
    );
    setInputValue(
      document.body.querySelector('input[name="email"]') as HTMLInputElement,
      'linus@sudosos.nl',
    );

    const form = document.body.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCreated).toHaveBeenCalledWith(77, { activationFailed: true });
  });

  it('keeps dialog open with an error alert when POST fails, and skips PATCH when canActivate is false', async () => {
    mocks.createMutateAsync.mockRejectedValueOnce(new Error('create failed'));
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();

    render(
      <CreateAccountDialog
        canActivate={false}
        onCreated={onCreated}
        onOpenChange={onOpenChange}
        open
      />,
    );

    expect(document.body.textContent).not.toContain('Activate immediately');

    setInputValue(
      document.body.querySelector('input[name="firstName"]') as HTMLInputElement,
      'Alan',
    );
    setInputValue(
      document.body.querySelector('input[name="email"]') as HTMLInputElement,
      'alan@sudosos.nl',
    );

    const form = document.body.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not create the account',
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();

    mocks.createMutateAsync.mockResolvedValueOnce({ id: 88, firstName: 'Alan' });
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(88, { activationFailed: false });
  });

  it('switches account type, toggles checkboxes, validates email format, and resets state on cancel', async () => {
    mocks.createMutateAsync.mockResolvedValueOnce({ id: 91, firstName: 'Nikola' });
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();

    render(
      <CreateAccountDialog
        canActivate
        onCreated={onCreated}
        onOpenChange={onOpenChange}
        open
      />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    selectOptionByLabel('Account type', 'Local admin', dialog);
    selectOptionByLabel('Account type', 'Invoice', dialog);

    setInputValue(
      dialog.querySelector('input[name="firstName"]') as HTMLInputElement,
      'Nikola',
    );
    setInputValue(
      dialog.querySelector('input[name="nickname"]') as HTMLInputElement,
      'Nik',
    );
    setInputValue(
      dialog.querySelector('input[name="email"]') as HTMLInputElement,
      'not-an-email',
    );

    const form = dialog.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();
    expect(dialog.textContent).toContain('Enter a valid email address.');
    expect(mocks.createMutateAsync).not.toHaveBeenCalled();

    setInputValue(
      dialog.querySelector('input[name="email"]') as HTMLInputElement,
      'nikola@sudosos.nl',
    );

    act(() => {
      findTriggerByLabel('18+', dialog).click();
      findTriggerByLabel('Allow negative balance', dialog).click();
      findTriggerByLabel('Activate immediately', dialog).click();
    });

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(mocks.createMutateAsync).toHaveBeenCalledWith({
      body: {
        type: 'INVOICE',
        firstName: 'Nikola',
        lastName: undefined,
        nickname: 'Nik',
        email: 'nikola@sudosos.nl',
        ofAge: true,
        canGoIntoDebt: true,
      },
    });
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(91, { activationFailed: false });

    mocks.createMutateAsync.mockRejectedValueOnce(new Error('fail'));
    setInputValue(
      dialog.querySelector('input[name="firstName"]') as HTMLInputElement,
      'Retry',
    );
    setInputValue(
      dialog.querySelector('input[name="email"]') as HTMLInputElement,
      'retry@sudosos.nl',
    );
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();
    expect(dialog.querySelector('[role="alert"]')).not.toBeNull();

    const cancelButton = [...dialog.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    );
    act(() => {
      cancelButton?.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    expect((dialog.querySelector('input[name="firstName"]') as HTMLInputElement).value).toBe('');
  });

  it('blocks form submit and dialog close while submitting and shows spinner label', async () => {
    mocks.createPending = true;
    const onOpenChange = vi.fn();

    render(
      <CreateAccountDialog
        canActivate
        onCreated={vi.fn()}
        onOpenChange={onOpenChange}
        open
      />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const submitBtn = [...dialog.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Creating...'),
    );
    expect(submitBtn?.disabled).toBe(true);
    expect(submitBtn?.getAttribute('aria-busy')).toBe('true');

    const form = dialog.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();
    expect(mocks.createMutateAsync).not.toHaveBeenCalled();

    const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Cancel"]');
    act(() => {
      closeBtn?.click();
    });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('UsersDirectoryView', () => {
  it('syncs URL search params and disables useUsersList for create-only roles', () => {
    mocks.search = { q: 'ada', type: 'MEMBER', status: 'active', page: '2' };
    render(<UsersDirectoryView />);

    expect(mocks.usersList).toHaveBeenCalledWith(
      {
        page: 2,
        pageSize: 20,
        search: 'ada',
        type: 'MEMBER',
        active: true,
        ofAge: undefined,
        deleted: false,
      },
      true,
    );

    const clearButton = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Clear filters',
    );
    act(() => clearButton?.click());
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users',
      resetScroll: false,
      search: {
        q: undefined,
        type: undefined,
        status: undefined,
        ofAge: undefined,
        deleted: undefined,
        page: undefined,
        pageSize: undefined,
      },
    });

    mocks.usersList.mockClear();
    mocks.session.mockReturnValue({
      user: { id: 9, type: 'LOCAL_USER' },
      organs: [],
      can: (action: string, _rel: string, resource: string) =>
        action === 'create' && resource === 'User',
    });
    render(<UsersDirectoryView />);
    expect(mocks.usersList).toHaveBeenCalledWith(expect.anything(), false);
    expect(host.querySelector('[data-testid="users-create-only-card"]')).not.toBeNull();
  });

  it('navigates to the created user detail page after account creation', async () => {
    mocks.createMutateAsync.mockResolvedValueOnce({ id: 99, firstName: 'Turing' });
    mocks.updateMutateAsync.mockResolvedValueOnce({ id: 99, active: true });
    render(<UsersDirectoryView />);

    const newBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('New account'),
    );
    act(() => newBtn?.click());

    setInputValue(
      document.body.querySelector('input[name="firstName"]') as HTMLInputElement,
      'Turing',
    );
    setInputValue(
      document.body.querySelector('input[name="email"]') as HTMLInputElement,
      'turing@sudosos.nl',
    );

    const form = document.body.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users/$userId',
      params: { userId: '99' },
    });
  });

  it('shows activation warning banner when activation fails after create', async () => {
    mocks.createMutateAsync.mockResolvedValueOnce({ id: 101, firstName: 'Noether' });
    mocks.updateMutateAsync.mockRejectedValueOnce(new Error('patch failed'));
    render(<UsersDirectoryView />);

    const newBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('New account'),
    );
    act(() => newBtn?.click());

    setInputValue(
      document.body.querySelector('input[name="firstName"]') as HTMLInputElement,
      'Noether',
    );
    setInputValue(
      document.body.querySelector('input[name="email"]') as HTMLInputElement,
      'noether@sudosos.nl',
    );

    const form = document.body.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(host.textContent).toContain('The account was created, but activating it failed');
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users/$userId',
      params: { userId: '101' },
      state: { activationFailed: true },
    });
  });

  it('handles loading, error retry, search navigation, row selection, list-only, and create-only creation', async () => {
    mocks.usersList.mockReturnValueOnce({
      isPending: true,
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: mocks.refetch,
    });
    render(<UsersDirectoryView />);
    expect(host.querySelector('[data-testid="users-directory-card-loading"]')).not.toBeNull();

    mocks.usersList.mockReturnValueOnce({
      isPending: false,
      isError: true,
      isSuccess: false,
      data: undefined,
      refetch: mocks.refetch,
    });
    render(<UsersDirectoryView />);
    expect(host.querySelector('[data-testid="users-directory-card-error"]')).not.toBeNull();
    const retryBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    );
    act(() => retryBtn?.click());
    expect(mocks.refetch).toHaveBeenCalledTimes(1);

    render(<UsersDirectoryView />);
    const searchInput = host.querySelector('input[type="search"]') as HTMLInputElement;
    setInputValue(searchInput, 'ada');
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users',
      resetScroll: false,
      search: {
        q: 'ada',
        type: undefined,
        status: undefined,
        ofAge: undefined,
        deleted: undefined,
        page: undefined,
      },
      replace: true,
    });

    act(() => {
      findTriggerByLabel('Deleted only', host).click();
    });
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users',
      resetScroll: false,
      search: {
        q: undefined,
        type: undefined,
        status: undefined,
        ofAge: undefined,
        deleted: 'true',
        page: undefined,
      },
      replace: false,
    });

    const adaLink = host.querySelector('a[href="/backoffice/users/1"]') as HTMLAnchorElement;
    act(() => adaLink.click());
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users/$userId',
      params: { userId: '1' },
      state: {
        breadcrumbTrail: [{ label: 'Users', to: '/users' }],
      },
    });

    mocks.session.mockReturnValue({
      user: { id: 2, type: 'LOCAL_USER' },
      organs: [],
      can: (action: string, _rel: string, resource: string) =>
        action === 'get' && resource === 'User',
    });
    render(<UsersDirectoryView />);
    expect(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('New account')),
    ).toBeUndefined();

    mocks.navigate.mockClear();
    mocks.createMutateAsync.mockResolvedValueOnce({ id: 202, firstName: 'OnlyCreate' });
    mocks.session.mockReturnValue({
      user: { id: 9, type: 'LOCAL_USER' },
      organs: [],
      can: (action: string, _rel: string, resource: string) =>
        action === 'create' && resource === 'User',
    });
    render(<UsersDirectoryView />);

    const newBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('New account'),
    );
    act(() => newBtn?.click());
    setInputValue(
      document.body.querySelector('input[name="firstName"]') as HTMLInputElement,
      'OnlyCreate',
    );
    setInputValue(
      document.body.querySelector('input[name="email"]') as HTMLInputElement,
      'only@sudosos.nl',
    );
    const form = document.body.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(mocks.createMutateAsync).toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});

describe('users routes', () => {
  it('registers navItems with canOpenUsers guard and authenticated directory/detail routes', () => {
    expect(navItems).toHaveLength(1);
    const item = navItems[0]!;
    expect(item.id).toBe('users');
    expect(item.domain).toBe('people');
    expect(item.order).toBe(1);
    expect(item.to).toBe('/users');
    expect(item.labelKey).toBe('users.nav');
    expect(
      item.isAllowed({
        user: { id: 1, type: 'LOCAL_ADMIN' },
        token: 'tok',
        can: () => true,
      }),
    ).toBe(true);
    expect(
      item.isAllowed({
        user: { id: 1, type: 'MEMBER' },
        token: 'tok',
        can: () => false,
      }),
    ).toBe(false);

    const trees = createBackofficeRouteTrees();
    const routes = registerRoutes(trees);
    const routeTree = assembleBackofficeRouteTree(trees, routes);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/users'] }),
      context: undefined!,
    });
    expect(Object.keys(router.routesById)).toEqual(
      expect.arrayContaining(['/authenticated/users', '/authenticated/users/$userId']),
    );

    const directoryRoute = router.routesById['/authenticated/users'];
    const detailRoute = router.routesById['/authenticated/users/$userId'];
    const validateDirectory = directoryRoute.options.validateSearch as (
      raw: Record<string, unknown>,
    ) => Record<string, string | undefined>;
    const validateDetail = detailRoute.options.validateSearch as (
      raw: Record<string, unknown>,
    ) => Record<string, string | undefined>;

    expect(
      validateDirectory({
        q: 'ada',
        type: 'MEMBER',
        status: 'active',
        ofAge: 'true',
        deleted: 'true',
        page: '3',
      }),
    ).toEqual({
      q: 'ada',
      type: 'MEMBER',
      status: 'active',
      ofAge: 'true',
      deleted: 'true',
      page: '3',
    });
    expect(validateDirectory({})).toEqual({
      q: undefined,
      type: undefined,
      status: undefined,
      ofAge: undefined,
      deleted: undefined,
      page: undefined,
    });

    expect(
      validateDetail({
        tab: 'ledger',
        month: '2026-04',
        lpage: '2',
        mpage: '4',
      }),
    ).toEqual({
      tab: 'ledger',
      month: '2026-04',
      lpage: '2',
      mpage: '4',
    });
    expect(validateDetail({ tab: 'invalid', month: 'bad', lpage: '0' })).toEqual({
      tab: undefined,
      month: undefined,
      lpage: undefined,
      mpage: undefined,
    });
  });
});
