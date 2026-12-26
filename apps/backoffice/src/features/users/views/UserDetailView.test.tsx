// @vitest-environment happy-dom
import {
  ApiError,
  can,
  type BalanceResponse,
  type FinancialMutationResponse,
  type PermissionEntry,
  type RoleWithPermissionsResponse,
  type SessionOrgan,
  type TransferResponse,
  type UserResponse,
  type UserTosResponse,
} from '@sudosos/api';
import { SUPER_ADMIN_PERMISSIONS } from '@sudosos/api/testing';
import { createSudososI18n } from '@sudosos/i18n';
import { ledgerLocales } from '@sudosos/ledger';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganMembersTab } from '../components/OrganMembersTab';
import { UserBalanceCard } from '../components/UserBalanceCard';
import { UserLedgerTab } from '../components/UserLedgerTab';
import { WaiveFinesDialog } from '../components/WaiveFinesDialog';
import type { EditableUserFormValues } from '../hooks/users.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserDetailFrame, UserDetailSkeleton, UserDetailView } from './UserDetailView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  params: { userId: '42' } as Record<string, unknown>,
  search: {} as Record<string, unknown>,
  navigate: vi.fn(),
  useUser: vi.fn(),
  useUserBalance: vi.fn(),
  useLedgerPage: vi.fn(),
  useOrganMembers: vi.fn(),
  useUserTos: vi.fn(),
  useUserRoles: vi.fn(),
  useTransactionDetail: vi.fn(),
  useTransferDetail: vi.fn(),
  useInvoiceUserDefaults: vi.fn(),
  waiveMutateAsync: vi.fn(),
  waiveReset: vi.fn(),
  waiveState: { isPending: false, isError: false },
  patchTypeMutateAsync: vi.fn(),
  patchTypeReset: vi.fn(),
  patchTypeState: { isPending: false, isError: false, error: undefined as unknown },
  deleteMutateAsync: vi.fn(),
  deleteReset: vi.fn(),
  deleteState: { isPending: false, isError: false, error: undefined as unknown },
  reopenMutateAsync: vi.fn(),
  reopenReset: vi.fn(),
  reopenState: { isPending: false, isError: false, error: undefined as unknown },
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useUser: mocks.useUser,
  useUserBalance: mocks.useUserBalance,
  useLedgerPage: mocks.useLedgerPage,
  useOrganMembers: mocks.useOrganMembers,
  useUserTos: mocks.useUserTos,
  useInvoiceUserDefaults: mocks.useInvoiceUserDefaults,
  useUpsertInvoiceUserDefaults: () => ({ mutateAsync: vi.fn() }),
  useDeleteInvoiceUserDefaults: () => ({ mutateAsync: vi.fn() }),
  useUserRoles: mocks.useUserRoles,
  useTransactionDetail: mocks.useTransactionDetail,
  useTransferDetail: mocks.useTransferDetail,
  usePatchUserType: () => ({
    mutateAsync: mocks.patchTypeMutateAsync,
    reset: mocks.patchTypeReset,
    isPending: mocks.patchTypeState.isPending,
    isError: mocks.patchTypeState.isError,
    error: mocks.patchTypeState.error,
  }),
  useDeleteUser: () => ({
    mutateAsync: mocks.deleteMutateAsync,
    reset: mocks.deleteReset,
    isPending: mocks.deleteState.isPending,
    isError: mocks.deleteState.isError,
    error: mocks.deleteState.error,
  }),
  useReopenUser: () => ({
    mutateAsync: mocks.reopenMutateAsync,
    reset: mocks.reopenReset,
    isPending: mocks.reopenState.isPending,
    isError: mocks.reopenState.isError,
    error: mocks.reopenState.error,
  }),
  useWaiveUserFines: () => ({
    mutateAsync: mocks.waiveMutateAsync,
    reset: mocks.waiveReset,
    isPending: mocks.waiveState.isPending,
    isError: mocks.waiveState.isError,
  }),
  useSetUserPin: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
  useLinkUserNfc: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
  useUnlinkUserNfc: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
  useSetUserLocalPassword: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
  useGenerateUserApiKey: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
  useRevokeUserApiKey: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    reset: vi.fn(),
  }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useParams: () => mocks.params,
  useSearch: () => mocks.search,
  useNavigate: () => mocks.navigate,
  Link: ({
    to,
    params,
    children,
    className,
  }: {
    to: string;
    params?: Record<string, string>;
    children?: ReactNode;
    className?: string;
  }) => {
    const resolved = params
      ? Object.entries(params).reduce((acc, [key, value]) => acc.replace(`$${key}`, value), to)
      : to;
    return (
      <a className={className} href={`/backoffice${resolved}`}>
        {children}
      </a>
    );
  },
}));

vi.mock('../components/UserOverviewTab', () => ({
  UserOverviewTab: ({
    user,
    canUpdateField,
    suppressLeaveGuard,
  }: {
    user: UserResponse;
    canUpdateField: (field: keyof EditableUserFormValues) => boolean;
    suppressLeaveGuard: boolean;
  }) => (
    <div data-testid="mock-overview-tab">
      <span>{user.firstName}</span>
      <span data-testid="mock-can-update-firstName">
        {String(canUpdateField('firstName'))}
      </span>
      <span data-testid="mock-suppress-leave-guard">{String(suppressLeaveGuard)}</span>
    </div>
  ),
}));

const i18n = createSudososI18n(ledgerLocales, { en: { users: en }, nl: { users: nl } });

const SELLER_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transaction', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transfer', attributes: ['*'] },
];

const memberUser: UserResponse = {
  id: 42,
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@gewis.nl',
  type: 'MEMBER',
  active: true,
  deleted: false,
  ofAge: true,
  canGoIntoDebt: true,
  tosRequired: true,
  acceptedToS: 'ACCEPTED',
  memberId: 7702,
};

const inactiveMemberWithoutNumber: UserResponse = {
  ...memberUser,
  id: 46,
  firstName: 'Alan',
  lastName: 'Turing',
  email: undefined,
  active: false,
  acceptedToS: 'NOT_ACCEPTED',
  memberId: undefined,
};

const deletedMember: UserResponse = {
  ...memberUser,
  id: 47,
  firstName: 'Charles',
  lastName: 'Babbage',
  active: false,
  deleted: true,
};

const localUser: UserResponse = {
  id: 43,
  firstName: 'Grace',
  lastName: 'Hopper',
  email: 'grace@sudosos.nl',
  type: 'LOCAL_USER',
  active: true,
  deleted: false,
  ofAge: true,
  canGoIntoDebt: false,
  tosRequired: true,
  acceptedToS: 'ACCEPTED',
};

const organUser: UserResponse = {
  id: 10,
  firstName: 'BAC',
  lastName: '',
  email: '',
  type: 'ORGAN',
  active: true,
  deleted: false,
  ofAge: false,
  canGoIntoDebt: false,
  tosRequired: false,
  acceptedToS: 'NOT_REQUIRED',
};

const integrationUser: UserResponse = {
  id: 11,
  firstName: 'Sync',
  lastName: 'Bot',
  email: '',
  type: 'INTEGRATION',
  active: true,
  deleted: false,
  ofAge: false,
  canGoIntoDebt: false,
  tosRequired: false,
  acceptedToS: 'NOT_REQUIRED',
};

const invoiceUser: UserResponse = {
  ...localUser,
  id: 55,
  firstName: 'Acme',
  lastName: 'BV',
  type: 'INVOICE',
};

const INVOICE_GET: PermissionEntry = {
  action: 'get',
  relation: 'all',
  resource: 'Invoice',
  attributes: ['*'],
};

const sampleBalance: BalanceResponse = {
  id: 42,
  firstName: 'Ada',
  lastName: 'Lovelace',
  type: 'MEMBER',
  active: true,
  deleted: false,
  date: '2026-11-12T10:00:00Z',
  lastTransactionDate: '2026-11-10T15:30:00Z',
  amount: { amount: 750, currency: 'EUR', precision: 2 },
  nrFines: 0,
};

const finedBalance: BalanceResponse = {
  ...sampleBalance,
  amount: { amount: -300, currency: 'EUR', precision: 2 },
  fine: { amount: 500, currency: 'EUR', precision: 2 },
  fineWaived: { amount: 100, currency: 'EUR', precision: 2 },
  nrFines: 2,
  fineSince: '2026-10-01T12:00:00Z',
};

const unwaivedFinedBalance: BalanceResponse = {
  ...sampleBalance,
  amount: { amount: -150, currency: 'EUR', precision: 2 },
  fine: { amount: 500, currency: 'EUR', precision: 2 },
  nrFines: 1,
};

const sampleTos: UserTosResponse = {
  status: 'ACCEPTED',
  currentVersion: '2.1',
  acceptances: [{ versionNumber: '2.1', acceptedAt: '2026-05-10T12:00:00Z' }],
};

const sampleRoles: RoleWithPermissionsResponse[] = [
  { id: 1, name: 'User', systemDefault: true, permissions: [] },
  { id: 2, name: 'SudoSOS - Admin', systemDefault: false, permissions: [] },
];

const purchaseRecord: FinancialMutationResponse = {
  type: 'transaction',
  mutation: {
    id: 1,
    version: 1,
    createdAt: '2026-11-10T12:00:00.000Z',
    from: { id: 42, firstName: 'Ada', lastName: 'Lovelace' },
    createdBy: { id: 42, firstName: 'Ada', lastName: 'Lovelace' },
    pointOfSale: { id: 3, name: 'Bar', revision: 1, useAuthentication: false },
    value: { amount: 250, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
};

const cardPaymentTransfer: TransferResponse = {
  id: 2,
  createdAt: '2026-11-10T12:05:00.000Z',
  description: 'Card payment',
  amountInclVat: { amount: 250, currency: 'EUR', precision: 2 },
  to: { id: 42, firstName: 'Ada', lastName: 'Lovelace' },
  terminalPayment: { id: 4, transactionId: 1 },
};

const cardPaymentRecord: FinancialMutationResponse = {
  type: 'transfer',
  mutation: cardPaymentTransfer,
};

const harness = {
  host: null as HTMLDivElement | null,
  root: null as Root | null,
};

function render(node: ReactNode) {
  act(() => {
    harness.root?.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  act(() => {
    descriptor?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function findButton(label: string, container: ParentNode = document.body): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!button) {
    throw new Error(`Button "${label}" not found`);
  }
  return button;
}

function queryButton(
  label: string,
  container: ParentNode = document.body,
): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

function clickTab(label: string, container: ParentNode = document.body) {
  const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!tab) {
    throw new Error(`Tab "${label}" not found`);
  }
  act(() => {
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    tab.click();
  });
}

function makeCan(entries: readonly PermissionEntry[]) {
  return (
    action: Parameters<typeof can>[1],
    relation: Parameters<typeof can>[2],
    resource: Parameters<typeof can>[3],
    attribute?: Parameters<typeof can>[4],
  ) => can(entries, action, relation, resource, attribute);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.params = { userId: '42' };
  mocks.search = {};
  mocks.waiveState.isPending = false;
  mocks.waiveState.isError = false;
  mocks.patchTypeState.isPending = false;
  mocks.patchTypeState.isError = false;
  mocks.patchTypeState.error = undefined;
  mocks.deleteState.isPending = false;
  mocks.deleteState.isError = false;
  mocks.deleteState.error = undefined;
  mocks.reopenState.isPending = false;
  mocks.reopenState.isError = false;
  mocks.reopenState.error = undefined;
  mocks.patchTypeMutateAsync.mockResolvedValue({});
  mocks.deleteMutateAsync.mockResolvedValue(undefined);
  mocks.reopenMutateAsync.mockResolvedValue(undefined);
  mocks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin', lastName: 'User' },
    organs: [] as SessionOrgan[],
    can: makeCan(SUPER_ADMIN_PERMISSIONS),
  });
  mocks.useUser.mockReturnValue({
    data: memberUser,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.useUserBalance.mockReturnValue({
    data: sampleBalance,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.useLedgerPage.mockReturnValue({
    data: { _pagination: { take: 20, skip: 0, count: 0 }, records: [] },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useOrganMembers.mockReturnValue({
    data: { _pagination: { take: 20, skip: 0, count: 0 }, records: [] },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useUserTos.mockReturnValue({
    data: sampleTos,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useUserRoles.mockReturnValue({
    data: sampleRoles,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useTransactionDetail.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
  });
  mocks.useTransferDetail.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
  });
  mocks.useInvoiceUserDefaults.mockReturnValue({
    data: null,
    isError: false,
    refetch: vi.fn(),
  });

  const host = document.createElement('div');
  document.body.append(host);
  harness.host = host;
  harness.root = createRoot(host);
});

afterEach(() => {
  act(() => harness.root?.unmount());
  harness.host?.remove();
  harness.host = null;
  harness.root = null;
  vi.unstubAllGlobals();
});

describe('UserDetailView', () => {
  it('fires zero balance or ledger queries when a Seller views another member', () => {
    const sellerOrgans: SessionOrgan[] = [
      { id: 10, firstName: 'BAC', deleted: false, active: true, type: 'ORGAN' },
    ];
    mocks.session.mockReturnValue({
      user: { id: 99, type: 'MEMBER', firstName: 'Bram', lastName: 'Seller' },
      organs: sellerOrgans,
      can: makeCan(SELLER_PERMISSIONS),
    });
    mocks.params = { userId: '42' };
    mocks.search = { tab: 'ledger' };

    render(<UserDetailView />);

    expect(mocks.useUser).toHaveBeenCalledWith(42, true);
    expect(mocks.useUserBalance).toHaveBeenCalledWith(42, false);
    expect(mocks.useLedgerPage).not.toHaveBeenCalled();
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).toBeNull();
    expect(harness.host?.textContent).not.toContain('Ledger');
    expect(harness.host?.querySelector('[data-testid="mock-overview-tab"]')).not.toBeNull();
  });

  it('enables balance, ledger, and members tab when a Seller views their own organ', () => {
    const sellerOrgans: SessionOrgan[] = [
      { id: 10, firstName: 'BAC', deleted: false, active: true, type: 'ORGAN' },
    ];
    mocks.session.mockReturnValue({
      user: { id: 99, type: 'MEMBER', firstName: 'Bram', lastName: 'Seller' },
      organs: sellerOrgans,
      can: makeCan(SELLER_PERMISSIONS),
    });
    mocks.params = { userId: '10' };
    mocks.useUser.mockReturnValue({
      data: organUser,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<UserDetailView />);

    expect(mocks.useUserBalance).toHaveBeenCalledWith(10, true);
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).not.toBeNull();
    expect(harness.host?.textContent).toContain('Ledger');
    expect(harness.host?.textContent).toContain('Members');
    expect(harness.host?.textContent).not.toContain('Access & credentials');
    expect(harness.host?.textContent).toContain('This organ is synced from AD/LDAP.');
  });

  function viewInvoicingTab(user: UserResponse, permissions: readonly PermissionEntry[]) {
    mocks.session.mockReturnValue({
      user: { id: 99, type: 'LOCAL_ADMIN', firstName: 'Tess', lastName: 'Treasurer' },
      organs: [],
      can: makeCan(permissions),
    });
    mocks.params = { userId: String(user.id) };
    mocks.search = { tab: 'invoicing' };
    mocks.useUser.mockReturnValue({
      data: user,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
  }

  function selectedTab(): string | null | undefined {
    return harness.host?.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
  }

  it('shows the invoicing tab on an invoice account to someone who may see all invoices', () => {
    viewInvoicingTab(invoiceUser, [...SELLER_PERMISSIONS, INVOICE_GET]);

    expect(selectedTab()).toBe('Invoicing');
    expect(mocks.useInvoiceUserDefaults).toHaveBeenCalledWith(55);
    expect(harness.host?.textContent).toContain('Billing details');
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).toBeNull();
  });

  it.each([
    ['another account type', memberUser, [...SELLER_PERMISSIONS, INVOICE_GET]],
    ['a caller without all invoices', invoiceUser, SELLER_PERMISSIONS],
    [
      'a caller with only their own invoices',
      invoiceUser,
      [...SELLER_PERMISSIONS, { ...INVOICE_GET, relation: 'own' as const }],
    ],
  ])('falls back to Overview and requests nothing for %s', (_case, user, permissions) => {
    viewInvoicingTab(user, permissions);

    expect(selectedTab()).toBe('Overview');
    expect(harness.host?.textContent).not.toContain('Invoicing');
    expect(mocks.useInvoiceUserDefaults).not.toHaveBeenCalled();
  });

  it('renders loading skeleton state while user query is pending', () => {
    mocks.useUser.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<UserDetailView />);

    expect(harness.host?.querySelector('[data-testid="user-detail-skeleton"]')).not.toBeNull();
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).not.toBeNull();

    mocks.search = { tab: 'access' };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-skeleton"]')).not.toBeNull();
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).toBeNull();

    render(<UserDetailSkeleton showBalance={false} />);
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).toBeNull();
  });

  it('shows the balance sidebar only on the Overview tab', () => {
    mocks.search = { tab: 'overview' };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).not.toBeNull();

    mocks.search = { tab: 'ledger' };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).toBeNull();

    mocks.search = { tab: 'access' };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-balance"]')).toBeNull();
  });

  it('renders NotFound for invalid or non-numeric userId params and accepts numeric userId', () => {
    mocks.params = { userId: 'not-a-number' };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-not-found"]')).not.toBeNull();
    expect(mocks.useUser).toHaveBeenCalledWith(0, false);

    mocks.params = { userId: '0' };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-not-found"]')).not.toBeNull();

    mocks.params = { userId: Number.NaN };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-not-found"]')).not.toBeNull();

    mocks.params = { userId: 42 };
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-ready"]')).not.toBeNull();
    expect(mocks.useUser).toHaveBeenCalledWith(42, true);
  });

  it('renders 404 NotFound state on ApiError 404', () => {
    mocks.useUser.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new ApiError(404, 'Not found', null),
      refetch: vi.fn(),
    });

    render(<UserDetailView />);

    expect(harness.host?.querySelector('[data-testid="user-detail-not-found"]')).not.toBeNull();
    expect(harness.host?.textContent).toContain('Account not found');
  });

  it('renders transient load error with retry and shows the own-account profile link when viewing self', () => {
    const refetch = vi.fn();
    mocks.useUser.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new ApiError(500, 'Server error', null),
      refetch,
    });

    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="user-detail-failed"]')).not.toBeNull();
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    mocks.session.mockReturnValue({
      user: { id: 42, type: 'MEMBER', firstName: 'Ada', lastName: 'Lovelace' },
      organs: [],
      can: makeCan(SUPER_ADMIN_PERMISSIONS),
    });
    mocks.useUser.mockReturnValue({
      data: memberUser,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<UserDetailView />);
    expect(harness.host?.querySelector('a[href="/profile"]')?.textContent).toContain(
      'Open my profile',
    );
  });

  it('renders badges and sync notices', () => {
    mocks.useUser.mockReturnValue({
      data: inactiveMemberWithoutNumber,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    expect(harness.host?.textContent).toContain('Inactive');
    expect(harness.host?.textContent).toContain('ToS pending');
    expect(harness.host?.textContent).toContain('This member is synced nightly from GEWISDB.');
    expect(harness.host?.querySelector('[data-testid="mock-can-update-firstName"]')?.textContent).toBe(
      'true',
    );

    mocks.useUser.mockReturnValue({
      data: integrationUser,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    expect(harness.host?.textContent).toContain(
      'This integration account is synced from AD/LDAP.',
    );

    mocks.useUser.mockReturnValue({
      data: localUser,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    expect(harness.host?.textContent).not.toContain('synced');
  });

  it('switches tabs and syncs URL search parameters for ledger month, ledger page, and members page', () => {
    mocks.params = { userId: '10' };
    mocks.search = { tab: 'overview' };
    mocks.useUser.mockReturnValue({
      data: organUser,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useLedgerPage.mockReturnValue({
      data: { _pagination: { take: 20, skip: 0, count: 40 }, records: [purchaseRecord] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.useOrganMembers.mockReturnValue({
      data: { _pagination: { take: 20, skip: 0, count: 40 }, records: [memberUser] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<UserDetailView />);

    clickTab('Ledger', harness.host ?? document.body);
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/users/$userId',
      params: { userId: '10' },
      search: { tab: 'ledger', month: undefined, lpage: undefined, mpage: undefined },
      state: expect.any(Function),
      replace: true,
      resetScroll: false,
    });

    mocks.search = { tab: 'ledger', month: '2026-11', lpage: '1' };
    render(<UserDetailView />);
    const monthInput = harness.host?.querySelector<HTMLInputElement>('input[type="month"]');
    expect(monthInput).not.toBeNull();
    setInputValue(monthInput as HTMLInputElement, '2026-10');
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/users/$userId',
      params: { userId: '10' },
      search: { tab: 'ledger', month: '2026-10', lpage: undefined, mpage: undefined },
      state: expect.any(Function),
      replace: true,
      resetScroll: false,
    });

    act(() => {
      findButton('Next', harness.host ?? document.body).click();
    });
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/users/$userId',
      params: { userId: '10' },
      search: { tab: 'ledger', month: '2026-11', lpage: '2', mpage: undefined },
      state: expect.any(Function),
      replace: true,
      resetScroll: false,
    });

    mocks.search = { tab: 'members', mpage: '1' };
    render(<UserDetailView />);
    act(() => {
      findButton('Next', harness.host ?? document.body).click();
    });
    expect(mocks.navigate).toHaveBeenLastCalledWith({
      to: '/users/$userId',
      params: { userId: '10' },
      search: { tab: 'members', month: undefined, lpage: undefined, mpage: '2' },
      state: expect.any(Function),
      replace: true,
      resetScroll: false,
    });

    mocks.search = { tab: 'access' };
    render(<UserDetailView />);
    expect(harness.host?.textContent).toContain('Effective roles');
  });

  it('wires balance retry and opens/closes WaiveFinesDialog from UserDetailView', () => {
    const refetchBalance = vi.fn();
    mocks.useUserBalance.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new ApiError(500, 'Boom', null),
      refetch: refetchBalance,
    });

    render(<UserDetailView />);
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(refetchBalance).toHaveBeenCalledTimes(1);

    mocks.useUserBalance.mockReturnValue({
      data: finedBalance,
      isPending: false,
      isError: false,
      error: null,
      refetch: refetchBalance,
    });

    render(<UserDetailView />);
    act(() => {
      findButton('Waive fines', harness.host ?? document.body).click();
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]') as HTMLElement).click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('handles UserDetailFrame fallback states for missing retry, missing user, and non-directory type', () => {
    render(<UserDetailFrame state="failed" />);
    expect(harness.host?.querySelector('[data-testid="user-detail-failed"]')).not.toBeNull();
    expect(queryButton('Try again', harness.host ?? document.body)).toBeUndefined();

    render(<UserDetailFrame state="ready" />);
    expect(harness.host?.querySelector('[data-testid="user-detail-ready"]')).toBeNull();

    const customTypeUser: UserResponse = {
      ...memberUser,
      type: 'POINT_OF_SALE' as UserResponse['type'],
    };
    render(<UserDetailFrame state="ready" user={customTypeUser} />);
    expect(harness.host?.textContent).toContain('POINT_OF_SALE');
  });
});

describe('UserDetailView account actions', () => {
  it('gates and confirms MEMBER to LOCAL_USER and LOCAL_USER to MEMBER conversions', async () => {
    const memberWithoutEmail: UserResponse = { ...memberUser, email: '', memberId: 7702 };
    mocks.useUser.mockReturnValue({
      data: memberWithoutEmail,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);

    expect(findButton('Convert to Local user', harness.host ?? document.body).disabled).toBe(true);
    expect(harness.host?.textContent).toContain(
      'Add an email address before converting the account type.',
    );

    const memberWithEmail: UserResponse = { ...memberUser, email: 'member@gewis.nl', memberId: 7702 };
    mocks.useUser.mockReturnValue({
      data: memberWithEmail,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);

    act(() => {
      findButton('Convert to Local user', harness.host ?? document.body).click();
    });
    const toLocalDialog = document.body.querySelector('[role="dialog"]')!;
    expect(toLocalDialog.textContent).toContain('from Member to Local user');

    await act(async () => {
      findButton('Convert to Local user', toLocalDialog).click();
      await Promise.resolve();
    });
    expect(mocks.patchTypeMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { userType: 'LOCAL_USER' },
    });

    const unlinkedLocal: UserResponse = {
      ...localUser,
      id: 42,
      email: 'local@sudosos.nl',
      memberId: undefined,
    };
    mocks.useUser.mockReturnValue({
      data: unlinkedLocal,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);

    expect(findButton('Convert to Member', harness.host ?? document.body).disabled).toBe(true);
    expect(harness.host?.textContent).toContain(
      'No GEWIS member number is linked to this account.',
    );

    const linkedLocal: UserResponse = {
      ...localUser,
      id: 42,
      email: 'local@sudosos.nl',
      memberId: 7702,
    };
    mocks.useUser.mockReturnValue({
      data: linkedLocal,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);

    act(() => {
      findButton('Convert to Member', harness.host ?? document.body).click();
    });
    const toMemberDialog = document.body.querySelector('[role="dialog"]')!;
    expect(toMemberDialog.textContent).toContain('Any local password will be removed.');

    await act(async () => {
      findButton('Convert to Member', toMemberDialog).click();
      await Promise.resolve();
    });
    expect(mocks.patchTypeMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { userType: 'MEMBER' },
    });
  });

  it('gates deletion on self, unknown balance, non-zero balance, and confirms zero-balance deletion via DELETE', async () => {
    mocks.session.mockReturnValue({
      user: { id: 42, type: 'MEMBER', firstName: 'Ada', lastName: 'Lovelace' },
      organs: [],
      can: makeCan(SUPER_ADMIN_PERMISSIONS),
    });
    render(<UserDetailView />);
    expect(findButton('Delete account', harness.host ?? document.body).disabled).toBe(true);
    expect(harness.host?.textContent).toContain('You cannot delete your own account.');

    mocks.session.mockReturnValue({
      user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin', lastName: 'User' },
      organs: [],
      can: makeCan(SUPER_ADMIN_PERMISSIONS),
    });
    mocks.useUserBalance.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    expect(findButton('Delete account', harness.host ?? document.body).disabled).toBe(true);
    expect(harness.host?.textContent).not.toContain('Check that balance is EUR 0.00');

    mocks.useUserBalance.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new Error('offline'),
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    expect(findButton('Delete account', harness.host ?? document.body).disabled).toBe(true);
    expect(harness.host?.textContent).toContain(
      'Check that balance is EUR 0.00 before deleting.',
    );

    mocks.useUserBalance.mockReturnValue({
      data: sampleBalance,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    expect(findButton('Delete account', harness.host ?? document.body).disabled).toBe(true);
    expect(harness.host?.textContent).toContain('Balance must be EUR 0.00 before deleting.');

    mocks.useUserBalance.mockReturnValue({
      data: { ...sampleBalance, amount: { amount: 0, currency: 'EUR', precision: 2 } },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);
    const deleteTrigger = findButton('Delete account', harness.host ?? document.body);
    expect(deleteTrigger.disabled).toBe(false);
    act(() => {
      deleteTrigger.click();
    });

    const deleteDialog = document.body.querySelector('[role="dialog"]')!;
    expect(deleteDialog.textContent).toContain('Delete Ada Lovelace?');

    await act(async () => {
      findButton('Delete account', deleteDialog).click();
      await Promise.resolve();
    });

    expect(mocks.deleteMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
    });
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/users' });
  });

  it('handles convert error, cancel reset, success status, and hides delete action when canDelete is false', async () => {
    mocks.session.mockReturnValue({
      user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin', lastName: 'User' },
      organs: [],
      can: makeCan([
        { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
        { action: 'update', relation: 'all', resource: 'User', attributes: ['type'] },
        { action: 'get', relation: 'all', resource: 'Balance', attributes: ['*'] },
      ]),
    });
    mocks.useUser.mockReturnValue({
      data: { ...memberUser, email: 'member@gewis.nl' },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);

    expect(queryButton('Delete account', harness.host ?? document.body)).toBeUndefined();

    act(() => {
      findButton('Convert to Local user', harness.host ?? document.body).click();
    });
    const dialog = document.body.querySelector('[role="dialog"]')!;
    act(() => {
      findButton('Cancel', dialog).click();
    });
    expect(mocks.patchTypeReset).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    mocks.patchTypeMutateAsync.mockRejectedValueOnce(new Error('convert failed'));
    act(() => {
      findButton('Convert to Local user', harness.host ?? document.body).click();
    });
    const errorDialog = document.body.querySelector('[role="dialog"]')!;
    await act(async () => {
      findButton('Convert to Local user', errorDialog).click();
      await Promise.resolve();
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    mocks.patchTypeState.isError = true;
    render(<UserDetailView />);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not change account type. Try again.',
    );

    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(mocks.patchTypeReset).toHaveBeenCalledTimes(2);

    mocks.patchTypeState.isError = false;
    mocks.patchTypeMutateAsync.mockResolvedValueOnce({});
    render(<UserDetailView />);
    act(() => {
      findButton('Convert to Local user', harness.host ?? document.body).click();
    });
    await act(async () => {
      findButton('Convert to Local user', document.body.querySelector('[role="dialog"]')!).click();
      await Promise.resolve();
    });
    expect(harness.host?.textContent).toContain('Account type updated.');
  });

  it('handles delete error and resets delete mutation state on cancel', async () => {
    mocks.useUserBalance.mockReturnValue({
      data: { ...sampleBalance, amount: { amount: 0, currency: 'EUR', precision: 2 } },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UserDetailView />);

    act(() => {
      findButton('Delete account', harness.host ?? document.body).click();
    });
    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(mocks.deleteReset).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    mocks.deleteMutateAsync.mockRejectedValueOnce(new Error('delete failed'));
    act(() => {
      findButton('Delete account', harness.host ?? document.body).click();
    });
    await act(async () => {
      findButton('Delete account', document.body.querySelector('[role="dialog"]')!).click();
      await Promise.resolve();
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    mocks.deleteState.isError = true;
    render(<UserDetailView />);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not delete this account. Ensure the balance is EUR 0.00 and try again.',
    );

    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(mocks.deleteReset).toHaveBeenCalledTimes(2);
  });

  it('keeps the delete and convert dialogs open while their request runs', () => {
    mocks.useUser.mockReturnValue({
      data: { ...memberUser, email: 'member@gewis.nl' },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useUserBalance.mockReturnValue({
      data: { ...sampleBalance, amount: { amount: 0, currency: 'EUR', precision: 2 } },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    const dialog = () => document.body.querySelector('[role="dialog"]');
    const pressClose = () =>
      act(() => dialog()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());

    for (const [action, state] of [
      ['Delete account', mocks.deleteState],
      ['Convert to Local user', mocks.patchTypeState],
    ] as const) {
      render(<UserDetailView />);
      act(() => findButton(action, harness.host ?? document.body).click());
      state.isPending = true;
      render(<UserDetailView />);
      pressClose();
      expect(dialog(), action).not.toBeNull();
      state.isPending = false;
      render(<UserDetailView />);
      pressClose();
      expect(dialog(), action).toBeNull();
    }
  });

  describe('reopening a deleted account', () => {
    function dialog(): HTMLElement {
      const element = document.body.querySelector<HTMLElement>('[role="dialog"]');
      if (!element) throw new Error('Dialog not found');
      return element;
    }

    it('says what comes back, sends nothing on cancel and reports the open account', async () => {
      mocks.params = { userId: String(deletedMember.id) };
      mocks.useUser.mockReturnValue({
        data: deletedMember,
        isPending: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      });
      render(<UserDetailView />);
      act(() => findButton('Reopen account', harness.host ?? document.body).click());
      expect(dialog().textContent).toContain('Reopen Charles Babbage?');
      expect(dialog().textContent).toContain('The account comes back inactive.');
      expect(dialog().textContent).toContain('at the next GEWIS sign-in, at the nightly sync');
      expect(dialog().textContent).toContain('Going into debt stays off.');
      expect(dialog().textContent).toContain('An NFC card has to be linked again.');

      act(() => findButton('Cancel', dialog()).click());
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
      expect(mocks.reopenMutateAsync).not.toHaveBeenCalled();

      act(() => findButton('Reopen account', harness.host ?? document.body).click());
      await act(async () => {
        findButton('Reopen account', dialog()).click();
        await Promise.resolve();
      });
      expect(mocks.reopenMutateAsync).toHaveBeenCalledWith({ path: { id: 47 } });
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();

      mocks.useUser.mockReturnValue({
        data: { ...deletedMember, deleted: false },
        isPending: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      });
      render(<UserDetailView />);
      expect(harness.host?.textContent).toContain(
        'The account is open again. It is still inactive.',
      );
      expect(queryButton('Reopen account', harness.host ?? document.body)).toBeUndefined();

      mocks.useUser.mockReturnValue({
        data: { ...deletedMember, deleted: false, active: true },
        isPending: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      });
      render(<UserDetailView />);
      expect(harness.host?.textContent).not.toContain('The account is open again.');
    });

    it('stays open while the request runs', () => {
      mocks.params = { userId: String(deletedMember.id) };
      mocks.useUser.mockReturnValue({
        data: deletedMember,
        isPending: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
      });
      render(<UserDetailView />);
      act(() => findButton('Reopen account', harness.host ?? document.body).click());
      mocks.reopenState.isPending = true;
      render(<UserDetailView />);
      expect(findButton('Reopening...', dialog()).getAttribute('aria-disabled')).toBe('true');
      act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
      expect(dialog()).not.toBeNull();
    });

    it('loads the account again when someone else already reopened it', async () => {
      const refetch = vi.fn();
      const error = new ApiError(409, 'Refused.', { code: 'USER_NOT_DELETED' });
      mocks.params = { userId: String(deletedMember.id) };
      mocks.reopenMutateAsync.mockRejectedValueOnce(error);
      mocks.useUser.mockReturnValue({
        data: deletedMember,
        isPending: false,
        isError: false,
        error: null,
        refetch,
      });
      render(<UserDetailView />);
      act(() => findButton('Reopen account', harness.host ?? document.body).click());
      await act(async () => {
        findButton('Reopen account', dialog()).click();
        await Promise.resolve();
      });
      expect(refetch).toHaveBeenCalledOnce();

      mocks.reopenState.isError = true;
      mocks.reopenState.error = error;
      mocks.useUser.mockReturnValue({
        data: { ...deletedMember, deleted: false },
        isPending: false,
        isError: false,
        error: null,
        refetch,
      });
      render(<UserDetailView />);
      expect(dialog().textContent).toContain('This account is already open.');
      expect(findButton('Reopen account', dialog()).disabled).toBe(true);
    });
  });

  it('suppresses the unsaved-changes guard while deleting', async () => {
    mocks.useUserBalance.mockReturnValue({
      data: { ...sampleBalance, amount: { amount: 0, currency: 'EUR', precision: 2 } },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.deleteState.isPending = true;
    render(<UserDetailView />);
    expect(harness.host?.querySelector('[data-testid="mock-suppress-leave-guard"]')?.textContent).toBe(
      'true',
    );
  });
});

describe('UserBalanceCard', () => {
  it('renders loading, error with retry, undefined idle state, and invalid date fallback', () => {
    const onRetry = vi.fn();
    render(
      <UserBalanceCard
        canWaive={false}
        isError={false}
        isPending
        onOpenWaive={vi.fn()}
        onRetry={onRetry}
      />,
    );
    expect(harness.host?.querySelector('[data-testid="balance-amount-skeleton"]')).not.toBeNull();
    expect(harness.host?.querySelector('[data-testid="balance-last-tx-skeleton"]')).not.toBeNull();

    render(
      <UserBalanceCard
        canWaive={false}
        isError
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={onRetry}
      />,
    );
    expect(harness.host?.textContent).toContain('Could not load balance.');
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    render(
      <UserBalanceCard
        canWaive={false}
        isError={false}
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={onRetry}
      />,
    );
    expect(harness.host?.querySelector('[data-testid="user-balance-amount"]')).toBeNull();
    expect(harness.host?.textContent).toContain('No purchases yet');

    render(
      <UserBalanceCard
        balance={{ ...sampleBalance, lastTransactionDate: 'not-a-date' }}
        canWaive={false}
        isError={false}
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={onRetry}
      />,
    );
    expect(harness.host?.textContent).toContain('not-a-date');
  });

  it('renders fines summary with optional waived row, fineSince date, and waive button gating', () => {
    const onOpenWaive = vi.fn();
    render(
      <UserBalanceCard
        balance={sampleBalance}
        canWaive
        isError={false}
        isPending={false}
        onOpenWaive={onOpenWaive}
        onRetry={vi.fn()}
      />,
    );
    expect(harness.host?.querySelector('[data-testid="user-fines-section"]')).toBeNull();

    render(
      <UserBalanceCard
        balance={unwaivedFinedBalance}
        canWaive={false}
        isError={false}
        isPending={false}
        onOpenWaive={onOpenWaive}
        onRetry={vi.fn()}
      />,
    );
    expect(harness.host?.querySelector('[data-testid="user-fines-section"]')).not.toBeNull();
    expect(queryButton('Waive fines', harness.host ?? document.body)).toBeUndefined();
    expect(queryButton('View fine breakdown', harness.host ?? document.body)).toBeDefined();
    expect(harness.host?.textContent).not.toContain('already waived');

    render(
      <UserBalanceCard
        balance={finedBalance}
        canWaive
        isError={false}
        isPending={false}
        onOpenWaive={onOpenWaive}
        onRetry={vi.fn()}
      />,
    );
    expect(harness.host?.textContent).toContain('already waived');
    act(() => {
      findButton('Waive fines', harness.host ?? document.body).click();
    });
    expect(onOpenWaive).toHaveBeenCalledTimes(1);
  });

  it('renders soft-deleted accounts read-only in UserDetailView', () => {
    mocks.useUser.mockReturnValue({
      data: { ...memberUser, deleted: true, active: false },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useUserBalance.mockReturnValue({
      data: finedBalance,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<UserDetailView />);
    expect(harness.host?.textContent).toContain('Deleted');
    expect(harness.host?.textContent).toContain(
      'This account has been deleted and is shown read-only.',
    );
    expect(queryButton('Save changes', harness.host ?? document.body)).toBeUndefined();
    expect(queryButton('Waive fines', harness.host ?? document.body)).toBeUndefined();
    expect(queryButton('View fine breakdown', harness.host ?? document.body)).toBeDefined();
  });
});

describe('offering to reopen an account', () => {
  const DELETE_ALL: PermissionEntry = {
    action: 'delete',
    relation: 'all',
    resource: 'User',
    attributes: ['*'],
  };
  const GET_ALL: PermissionEntry = { ...DELETE_ALL, action: 'get' };
  const DELETE_ORGAN: PermissionEntry = { ...DELETE_ALL, relation: 'organ' };

  it.each<[string, UserResponse, PermissionEntry[], boolean]>([
    ['a deleted member', deletedMember, [GET_ALL, DELETE_ALL], true],
    ['an open account', memberUser, [GET_ALL, DELETE_ALL], false],
    [
      'a deleted point of sale',
      { ...deletedMember, type: 'POINT_OF_SALE' },
      [GET_ALL, DELETE_ALL],
      false,
    ],
    ['a deleted member without the grant', deletedMember, [GET_ALL, DELETE_ORGAN], false],
  ])('for %s', (_name, user, permissions, expected) => {
    mocks.session.mockReturnValue({
      user: { id: 1, type: 'LOCAL_USER', firstName: 'Vera', lastName: 'Viewer' },
      organs: [{ id: user.id, firstName: 'Own', lastName: 'Organ' }] as SessionOrgan[],
      can: makeCan(permissions),
    });
    mocks.useUser.mockReturnValue({
      data: user,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.params = { userId: String(user.id) };
    render(<UserDetailView />);
    expect(queryButton('Reopen account', harness.host ?? document.body) !== undefined).toBe(
      expected,
    );
  });
});

describe('WaiveFinesDialog', () => {
  it('submits full waiver in all mode and handles closed state', async () => {
    const onOpenChange = vi.fn();
    mocks.waiveMutateAsync.mockResolvedValueOnce(undefined);

    render(
      <WaiveFinesDialog
        balance={unwaivedFinedBalance}
        onOpenChange={onOpenChange}
        open={false}
        userId={42}
      />,
    );
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    render(
      <WaiveFinesDialog
        balance={unwaivedFinedBalance}
        onOpenChange={onOpenChange}
        open
        userId={42}
      />,
    );
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).not.toContain('already waived. Entering a new amount');

    await act(async () => {
      findButton('Waive fines', dialog).click();
      await Promise.resolve();
    });

    expect(mocks.waiveMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: {
        amount: { amount: 500, currency: 'EUR', precision: 2 },
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('validates partial amounts, shows auto-clear and replacement warnings, and submits valid partial amount', async () => {
    const onOpenChange = vi.fn();
    mocks.waiveMutateAsync.mockResolvedValueOnce(undefined);

    render(
      <WaiveFinesDialog
        balance={finedBalance}
        onOpenChange={onOpenChange}
        open
        userId={42}
      />,
    );
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('is already waived.');

    const amountInput = dialog.querySelector<HTMLInputElement>('input[inputmode="decimal"]');
    expect(amountInput).not.toBeNull();

    setInputValue(amountInput as HTMLInputElement, 'abc');
    await act(async () => {
      findButton('Waive fines', dialog).click();
      await Promise.resolve();
    });
    expect(dialog.textContent).toContain(
      'Enter an amount between EUR 0.01 and the total unpaid fines.',
    );

    setInputValue(amountInput as HTMLInputElement, '6.00');
    expect(dialog.textContent).not.toContain(
      'Enter an amount between EUR 0.01 and the total unpaid fines.',
    );
    await act(async () => {
      findButton('Waive fines', dialog).click();
      await Promise.resolve();
    });
    expect(dialog.textContent).toContain(
      'Enter an amount between EUR 0.01 and the total unpaid fines.',
    );

    setInputValue(amountInput as HTMLInputElement, '2.00');
    expect(dialog.textContent).not.toContain('automatically clears the remaining fine group');

    setInputValue(amountInput as HTMLInputElement, '4.50');
    expect(dialog.textContent).toContain('automatically clears the remaining fine group');

    await act(async () => {
      findButton('Waive fines', dialog).click();
      await Promise.resolve();
    });
    expect(mocks.waiveMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: {
        amount: { amount: 450, currency: 'EUR', precision: 2 },
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('handles mutation error, pending submit guard, and cancel', async () => {
    const onOpenChange = vi.fn();
    mocks.waiveMutateAsync.mockRejectedValueOnce(new ApiError(500, 'Boom', null));

    render(
      <WaiveFinesDialog
        balance={finedBalance}
        onOpenChange={onOpenChange}
        open
        userId={42}
      />,
    );
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    mocks.waiveState.isError = true;

    await act(async () => {
      findButton('Waive fines', dialog).click();
      await Promise.resolve();
    });
    render(
      <WaiveFinesDialog
        balance={finedBalance}
        onOpenChange={onOpenChange}
        open
        userId={42}
      />,
    );
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not waive fines. Try again.',
    );
    expect(onOpenChange).not.toHaveBeenCalled();

    mocks.waiveState.isPending = true;
    render(
      <WaiveFinesDialog
        balance={finedBalance}
        onOpenChange={onOpenChange}
        open
        userId={42}
      />,
    );
    const pendingDialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(findButton('Waiving...', pendingDialog).disabled).toBe(true);
    const form = pendingDialog.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(mocks.waiveMutateAsync).toHaveBeenCalledTimes(1);

    mocks.waiveState.isPending = false;
    render(
      <WaiveFinesDialog
        balance={finedBalance}
        onOpenChange={onOpenChange}
        open
        userId={42}
      />,
    );
    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]') as HTMLElement).click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('OrganMembersTab', () => {
  it('renders loading skeletons for both email visibility modes and error retry', () => {
    const refetch = vi.fn();
    mocks.useOrganMembers.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      refetch,
    });

    render(
      <OrganMembersTab canSeeEmail={false} onChangePage={vi.fn()} organId={10} page={1} />,
    );
    expect(harness.host?.querySelector('[aria-busy="true"]')).not.toBeNull();

    render(
      <OrganMembersTab canSeeEmail onChangePage={vi.fn()} organId={10} page={1} />,
    );
    expect(harness.host?.querySelector('[aria-busy="true"]')).not.toBeNull();

    mocks.useOrganMembers.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      refetch,
    });

    render(
      <OrganMembersTab canSeeEmail onChangePage={vi.fn()} organId={10} page={1} />,
    );
    expect(harness.host?.textContent).toContain('Could not load organ members.');
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('renders empty state, active/inactive/deleted badges, email gating, and pagination', () => {
    const onChangePage = vi.fn();
    mocks.useOrganMembers.mockReturnValue({
      data: { _pagination: { take: 20, skip: 0, count: 0 }, records: [] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <OrganMembersTab
        canSeeEmail={false}
        onChangePage={onChangePage}
        organId={10}
        page={1}
      />,
    );
    expect(harness.host?.textContent).toContain('This organ currently has no members.');
    expect(findButton('Previous', harness.host ?? document.body).disabled).toBe(true);

    mocks.useOrganMembers.mockReturnValue({
      data: {
        _pagination: { take: 20, skip: 0, count: 25 },
        records: [memberUser, inactiveMemberWithoutNumber, deletedMember],
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <OrganMembersTab canSeeEmail={false} onChangePage={onChangePage} organId={10} page={1} />,
    );
    expect(harness.host?.querySelector('a[href="/backoffice/users/42"]')?.textContent).toBe(
      'Ada Lovelace',
    );
    expect(harness.host?.textContent).toContain('7702');
    expect(harness.host?.textContent).toContain('Active');
    expect(harness.host?.textContent).toContain('Inactive');
    expect(harness.host?.textContent).toContain('Deleted');
    expect(harness.host?.textContent).not.toContain('ada@gewis.nl');
    expect(findButton('Previous', harness.host ?? document.body).disabled).toBe(true);

    act(() => {
      findButton('Next', harness.host ?? document.body).click();
    });
    expect(onChangePage).toHaveBeenCalledWith(2);

    render(
      <OrganMembersTab canSeeEmail onChangePage={onChangePage} organId={10} page={2} />,
    );
    expect(harness.host?.textContent).toContain('ada@gewis.nl');
    expect(findButton('Next', harness.host ?? document.body).disabled).toBe(true);
    act(() => {
      findButton('Previous', harness.host ?? document.body).click();
    });
    expect(onChangePage).toHaveBeenCalledWith(1);

    mocks.useOrganMembers.mockReturnValue({
      data: { _pagination: { take: 20, skip: 20, count: 20 }, records: [] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <OrganMembersTab canSeeEmail={false} onChangePage={onChangePage} organId={10} page={2} />,
    );
    expect(queryButton('Previous', harness.host ?? document.body)).toBeDefined();
  });
});

describe('UserLedgerTab', () => {
  it('renders loading skeleton, error with retry, empty state, and month filter controls', () => {
    const onChangeMonth = vi.fn();
    const refetch = vi.fn();

    mocks.useLedgerPage.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      refetch,
    });
    render(
      <UserLedgerTab
        month=""
        onChangeMonth={onChangeMonth}
        onChangePage={vi.fn()}
        page={1}
        userId={42}
      />,
    );
    expect(queryButton('All time', harness.host ?? document.body)).toBeUndefined();
    expect(harness.host?.querySelector('[role="status"]')).not.toBeNull();

    mocks.useLedgerPage.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      refetch,
    });
    render(
      <UserLedgerTab
        month="2026-11"
        onChangeMonth={onChangeMonth}
        onChangePage={vi.fn()}
        page={1}
        userId={42}
      />,
    );
    expect(mocks.useLedgerPage).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        page: 1,
        fromDate: expect.any(String),
        tillDate: expect.any(String),
      }),
    );
    expect(harness.host?.textContent).toContain('Could not load financial history.');
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    const monthInput = harness.host?.querySelector<HTMLInputElement>('input[type="month"]');
    setInputValue(monthInput as HTMLInputElement, '2026-09');
    expect(onChangeMonth).toHaveBeenCalledWith('2026-09');

    act(() => {
      findButton('All time', harness.host ?? document.body).click();
    });
    expect(onChangeMonth).toHaveBeenCalledWith('');

    mocks.useLedgerPage.mockReturnValue({
      data: { _pagination: { take: 20, skip: 0, count: 0 }, records: [] },
      isPending: false,
      isError: false,
      refetch,
    });
    render(
      <UserLedgerTab
        month=""
        onChangeMonth={onChangeMonth}
        onChangePage={vi.fn()}
        page={1}
        userId={42}
      />,
    );
    expect(harness.host?.textContent).toContain('No financial activity found for this account.');
    expect(findButton('Previous', harness.host ?? document.body).disabled).toBe(true);
  });

  it('opens and closes LedgerEntryDialog, follows linked entry, and paginates Previous/Next', () => {
    const onChangePage = vi.fn();
    mocks.useLedgerPage.mockReturnValue({
      data: {
        _pagination: { take: 20, skip: 0, count: 40 },
        records: [cardPaymentRecord, purchaseRecord],
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.useTransferDetail.mockReturnValue({
      data: cardPaymentTransfer,
      isPending: false,
      isError: false,
    });

    render(
      <UserLedgerTab
        month=""
        onChangeMonth={vi.fn()}
        onChangePage={onChangePage}
        page={1}
        userId={42}
      />,
    );

    const entryButtons = [...(harness.host?.querySelectorAll<HTMLButtonElement>('ul button') ?? [])];
    expect(entryButtons.length).toBeGreaterThanOrEqual(2);

    act(() => {
      entryButtons[0]?.click();
    });
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('so the balance did not change');

    const linkedPurchaseButton = [...(dialog?.querySelectorAll('button') ?? [])].find((btn) =>
      btn.textContent?.includes('Purchase #1'),
    );
    if (linkedPurchaseButton) {
      act(() => {
        linkedPurchaseButton.click();
      });
    }

    const closeBtn = document.body.querySelector<HTMLButtonElement>(
      '[role="dialog"] button[aria-label="Close"]',
    );
    act(() => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    expect(findButton('Previous', harness.host ?? document.body).disabled).toBe(true);
    act(() => {
      findButton('Next', harness.host ?? document.body).click();
    });
    expect(onChangePage).toHaveBeenCalledWith(2);

    render(
      <UserLedgerTab
        month=""
        onChangeMonth={vi.fn()}
        onChangePage={onChangePage}
        page={2}
        userId={42}
      />,
    );
    expect(findButton('Next', harness.host ?? document.body).disabled).toBe(true);
    act(() => {
      findButton('Previous', harness.host ?? document.body).click();
    });
    expect(onChangePage).toHaveBeenCalledWith(1);

    mocks.useLedgerPage.mockReturnValue({
      data: { _pagination: { take: 20, skip: 20, count: 20 }, records: [] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(
      <UserLedgerTab
        month=""
        onChangeMonth={vi.fn()}
        onChangePage={onChangePage}
        page={2}
        userId={42}
      />,
    );
    expect(queryButton('Previous', harness.host ?? document.body)).toBeDefined();
  });
});
