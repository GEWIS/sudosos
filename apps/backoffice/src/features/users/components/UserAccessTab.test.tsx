// @vitest-environment happy-dom
import {
  ApiError,
  can,
  type PermissionEntry,
  type RoleWithPermissionsResponse,
  type SessionOrgan,
  type UserResponse,
  type UserTosResponse,
} from '@sudosos/api';
import { SUPER_ADMIN_PERMISSIONS } from '@sudosos/api/testing';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { canAccessUserAccessTab, UserAccessTab } from './UserAccessTab';

interface MutationMockState {
  isPending: boolean;
  isError: boolean;
  error: unknown;
}

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  useUserTos: vi.fn(),
  useUserRoles: vi.fn(),
  setPin: vi.fn(),
  setPinReset: vi.fn(),
  setPinState: { isPending: false, isError: false, error: null } as MutationMockState,
  linkNfc: vi.fn(),
  linkNfcReset: vi.fn(),
  linkNfcState: { isPending: false, isError: false, error: null } as MutationMockState,
  unlinkNfc: vi.fn(),
  unlinkNfcReset: vi.fn(),
  unlinkNfcState: { isPending: false, isError: false, error: null } as MutationMockState,
  setLocalPassword: vi.fn(),
  setLocalPasswordReset: vi.fn(),
  setLocalPasswordState: { isPending: false, isError: false, error: null } as MutationMockState,
  generateApiKey: vi.fn(),
  generateApiKeyReset: vi.fn(),
  generateApiKeyState: { isPending: false, isError: false, error: null } as MutationMockState,
  revokeApiKey: vi.fn(),
  revokeApiKeyReset: vi.fn(),
  revokeApiKeyState: { isPending: false, isError: false, error: null } as MutationMockState,
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useUserTos: mocks.useUserTos,
  useUserRoles: mocks.useUserRoles,
  useSetUserPin: () => ({
    mutateAsync: mocks.setPin,
    reset: mocks.setPinReset,
    isPending: mocks.setPinState.isPending,
    isError: mocks.setPinState.isError,
    error: mocks.setPinState.error,
  }),
  useLinkUserNfc: () => ({
    mutateAsync: mocks.linkNfc,
    reset: mocks.linkNfcReset,
    isPending: mocks.linkNfcState.isPending,
    isError: mocks.linkNfcState.isError,
    error: mocks.linkNfcState.error,
  }),
  useUnlinkUserNfc: () => ({
    mutateAsync: mocks.unlinkNfc,
    reset: mocks.unlinkNfcReset,
    isPending: mocks.unlinkNfcState.isPending,
    isError: mocks.unlinkNfcState.isError,
    error: mocks.unlinkNfcState.error,
  }),
  useSetUserLocalPassword: () => ({
    mutateAsync: mocks.setLocalPassword,
    reset: mocks.setLocalPasswordReset,
    isPending: mocks.setLocalPasswordState.isPending,
    isError: mocks.setLocalPasswordState.isError,
    error: mocks.setLocalPasswordState.error,
  }),
  useGenerateUserApiKey: () => ({
    mutateAsync: mocks.generateApiKey,
    reset: mocks.generateApiKeyReset,
    isPending: mocks.generateApiKeyState.isPending,
    isError: mocks.generateApiKeyState.isError,
    error: mocks.generateApiKeyState.error,
  }),
  useRevokeUserApiKey: () => ({
    mutateAsync: mocks.revokeApiKey,
    reset: mocks.revokeApiKeyReset,
    isPending: mocks.revokeApiKeyState.isPending,
    isError: mocks.revokeApiKeyState.isError,
    error: mocks.revokeApiKeyState.error,
  }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({
    to,
    children,
    className,
  }: {
    to: string;
    children?: ReactNode;
    className?: string;
  }) => (
    <a className={className} href={`/backoffice${to}`}>
      {children}
    </a>
  ),
}));

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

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

const localAdminUser: UserResponse = {
  ...localUser,
  id: 44,
  type: 'LOCAL_ADMIN',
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

const invoiceUser: UserResponse = {
  ...localUser,
  id: 45,
  type: 'INVOICE',
  tosRequired: false,
  acceptedToS: 'NOT_REQUIRED',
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

const harness = {
  host: null as HTMLDivElement | null,
  root: null as Root | null,
};

function makeCan(entries: readonly PermissionEntry[]) {
  return (
    action: Parameters<typeof can>[1],
    relation: Parameters<typeof can>[2],
    resource: Parameters<typeof can>[3],
    attribute?: Parameters<typeof can>[4],
  ) => can(entries, action, relation, resource, attribute);
}

function setPermissions(entries: readonly PermissionEntry[]) {
  mocks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin', lastName: 'User' },
    organs: [] as SessionOrgan[],
    can: makeCan(entries),
  });
}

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

function findDialog(): HTMLElement {
  const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
  if (!dialog) {
    throw new Error('Dialog not found');
  }
  return dialog;
}

function resetMutationState(state: MutationMockState) {
  state.isPending = false;
  state.isError = false;
  state.error = null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  resetMutationState(mocks.setPinState);
  resetMutationState(mocks.linkNfcState);
  resetMutationState(mocks.unlinkNfcState);
  resetMutationState(mocks.setLocalPasswordState);
  resetMutationState(mocks.generateApiKeyState);
  resetMutationState(mocks.revokeApiKeyState);

  setPermissions(SUPER_ADMIN_PERMISSIONS);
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

describe('canAccessUserAccessTab', () => {
  it('returns false when actor holds no matching grants', () => {
    expect(canAccessUserAccessTab(memberUser, 'all', makeCan([]))).toBe(false);
    expect(
      canAccessUserAccessTab(
        organUser,
        'all',
        makeCan([{ action: 'get', relation: 'all', resource: 'User', attributes: ['*'] }]),
      ),
    ).toBe(false);
    expect(
      canAccessUserAccessTab(
        memberUser,
        'all',
        makeCan([
          { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['password'] },
        ]),
      ),
    ).toBe(false);
  });

  it('returns true for each individual access grant', () => {
    expect(
      canAccessUserAccessTab(
        memberUser,
        'all',
        makeCan([{ action: 'get', relation: 'all', resource: 'User', attributes: ['*'] }]),
      ),
    ).toBe(true);
    expect(
      canAccessUserAccessTab(
        organUser,
        'all',
        makeCan([{ action: 'get', relation: 'all', resource: 'Roles', attributes: ['*'] }]),
      ),
    ).toBe(true);
    expect(
      canAccessUserAccessTab(
        organUser,
        'all',
        makeCan([
          { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['pin'] },
        ]),
      ),
    ).toBe(true);
    expect(
      canAccessUserAccessTab(
        organUser,
        'all',
        makeCan([
          { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['nfcCode'] },
        ]),
      ),
    ).toBe(true);
    expect(
      canAccessUserAccessTab(
        organUser,
        'all',
        makeCan([
          { action: 'delete', relation: 'all', resource: 'Authenticator', attributes: ['nfcCode'] },
        ]),
      ),
    ).toBe(true);
    expect(
      canAccessUserAccessTab(
        localUser,
        'all',
        makeCan([
          { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['password'] },
        ]),
      ),
    ).toBe(true);
    expect(
      canAccessUserAccessTab(
        organUser,
        'all',
        makeCan([
          { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['key'] },
        ]),
      ),
    ).toBe(true);
  });
});

describe('UserAccessTab ToS card', () => {
  it('renders loading, error with retry, status badges, empty history, and invalid date fallback', () => {
    const refetch = vi.fn();
    mocks.useUserTos.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.querySelector('[aria-busy="true"]')).not.toBeNull();

    mocks.useUserTos.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Could not load Terms of Service status.');
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    mocks.useUserTos.mockReturnValue({
      data: {
        status: 'ACCEPTED',
        currentVersion: '2.1',
        acceptances: [
          { versionNumber: '2.1', acceptedAt: '2026-05-10T12:00:00Z' },
          { versionNumber: '1.0', acceptedAt: 'not-a-date' },
        ],
      },
      isPending: false,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Accepted');
    expect(harness.host?.textContent).toContain('2.1');
    expect(harness.host?.textContent).toContain('not-a-date');

    mocks.useUserTos.mockReturnValue({
      data: {
        status: 'NOT_ACCEPTED',
        currentVersion: '3.0',
        acceptances: [],
      },
      isPending: false,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Not accepted');
    expect(harness.host?.textContent).toContain('No accepted versions recorded.');

    mocks.useUserTos.mockReturnValue({
      data: {
        status: 'NOT_REQUIRED',
        currentVersion: '3.0',
        acceptances: [],
      },
      isPending: false,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Not required');

    mocks.useUserTos.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Terms of Service');
    expect(harness.host?.textContent).not.toContain('Accepted versions');
  });

  it('hides the ToS card when tosRequired is false or User read grant is missing', () => {
    render(<UserAccessTab relation="all" user={organUser} />);
    expect(mocks.useUserTos).toHaveBeenCalledWith(10, false);
    expect(harness.host?.textContent).not.toContain('Terms of Service');

    setPermissions([{ action: 'get', relation: 'all', resource: 'Roles', attributes: ['*'] }]);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(mocks.useUserTos).toHaveBeenCalledWith(42, false);
    expect(harness.host?.textContent).not.toContain('Terms of Service');
  });
});

describe('UserAccessTab Roles card', () => {
  it('renders loading, error with retry, empty state, and non-empty roles with Access control link', () => {
    const refetch = vi.fn();
    mocks.useUserRoles.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(harness.host?.querySelector('a[href="/backoffice/access-control"]')?.textContent).toBe(
      'Manage in Access control',
    );

    mocks.useUserRoles.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Could not load roles.');
    act(() => {
      findButton('Try again', harness.host ?? document.body).click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    mocks.useUserRoles.mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('No roles assigned.');

    mocks.useUserRoles.mockReturnValue({
      data: [
        ...sampleRoles,
        {
          id: 3,
          name: 'Member default',
          systemDefault: true,
          userTypes: ['MEMBER', 'CUSTOM_TYPE'],
          permissions: [],
        },
      ],
      isPending: false,
      isError: false,
      refetch,
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.querySelector('table')).not.toBeNull();
    expect(harness.host?.textContent).toContain('Role');
    expect(harness.host?.textContent).toContain('Source');
    expect(harness.host?.textContent).toContain('User');
    expect(harness.host?.textContent).toContain('Default');
    expect(harness.host?.textContent).toContain('SudoSOS - Admin');
    expect(harness.host?.textContent).toContain('Assigned');
    expect(harness.host?.textContent).toContain('Member default');
    expect(harness.host?.textContent).toContain('Default (Member, CUSTOM_TYPE)');
  });

  it('hides Access control link without write role grants and hides Roles card without read grant', () => {
    setPermissions([{ action: 'get', relation: 'all', resource: 'Roles', attributes: ['*'] }]);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(harness.host?.textContent).toContain('Effective roles');
    expect(harness.host?.querySelector('a[href="/backoffice/access-control"]')).toBeNull();

    setPermissions([{ action: 'get', relation: 'all', resource: 'User', attributes: ['*'] }]);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(mocks.useUserRoles).toHaveBeenCalledWith(42, false);
    expect(harness.host?.textContent).not.toContain('Effective roles');
    expect(harness.host?.textContent).not.toContain('Credentials');
  });
});

describe('UserAccessTab PIN dialog', () => {
  it('validates PIN, submits valid PIN, resets, and shows inline success feedback', async () => {
    mocks.setPin.mockResolvedValueOnce(undefined);
    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Set PIN', harness.host ?? document.body).click();
    });

    const dialog = findDialog();
    const pinInput = dialog.querySelector<HTMLInputElement>('input');
    expect(pinInput).not.toBeNull();

    setInputValue(pinInput as HTMLInputElement, '12');
    await act(async () => {
      findButton('Save changes', dialog).click();
      await Promise.resolve();
    });
    expect(dialog.textContent).toContain('Enter a 4-digit PIN (0000-9999).');
    expect(mocks.setPin).not.toHaveBeenCalled();

    setInputValue(pinInput as HTMLInputElement, '1234');
    await act(async () => {
      findButton('Save changes', dialog).click();
      await Promise.resolve();
    });

    expect(mocks.setPin).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { pin: '1234' },
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(harness.host?.textContent).toContain('PIN updated.');
  });

  it('handles PIN mutation error, pending state, cancel, and close button', async () => {
    mocks.setPin.mockRejectedValueOnce(new ApiError(500, 'Boom', null));
    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Set PIN', harness.host ?? document.body).click();
    });

    const dialog = findDialog();
    const pinInput = dialog.querySelector<HTMLInputElement>('input') as HTMLInputElement;
    setInputValue(pinInput, '4321');
    mocks.setPinState.isError = true;

    await act(async () => {
      findButton('Save changes', dialog).click();
      await Promise.resolve();
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findDialog().textContent).toContain('Could not update PIN.');

    mocks.setPinState.isPending = true;
    render(<UserAccessTab relation="all" user={memberUser} />);
    const pendingDialog = findDialog();
    expect(findButton('Saving...', pendingDialog).disabled).toBe(true);
    const form = pendingDialog.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(mocks.setPin).toHaveBeenCalledTimes(1);

    mocks.setPinState.isPending = false;
    render(<UserAccessTab relation="all" user={memberUser} />);
    act(() => {
      findButton('Cancel', findDialog()).click();
    });
    expect(mocks.setPinReset).toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => {
      findButton('Set PIN', harness.host ?? document.body).click();
    });
    const closeBtn = findDialog().querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    act(() => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('hides PIN row when actor lacks pin update grant', () => {
    setPermissions([
      { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['key'] },
    ]);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(queryButton('Set PIN', harness.host ?? document.body)).toBeUndefined();
  });
});

describe('UserAccessTab NFC card link and unlink', () => {
  it('validates empty NFC code, links valid code, and shows success feedback', async () => {
    mocks.linkNfc.mockResolvedValueOnce(undefined);
    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Link NFC card', harness.host ?? document.body).click();
    });

    const dialog = findDialog();
    const input = dialog.querySelector<HTMLInputElement>('input') as HTMLInputElement;
    setInputValue(input, '   ');
    await act(async () => {
      findButton('Link NFC card', dialog).click();
      await Promise.resolve();
    });
    expect(dialog.textContent).toContain('Enter an NFC code.');
    expect(mocks.linkNfc).not.toHaveBeenCalled();

    setInputValue(input, '04:AA:BB:CC');
    await act(async () => {
      findButton('Link NFC card', dialog).click();
      await Promise.resolve();
    });

    expect(mocks.linkNfc).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { nfcCode: '04:AA:BB:CC' },
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(harness.host?.textContent).toContain('NFC card linked.');
  });

  it('shows duplicate error for a card in use, generic error on 500, pending state, cancel, and close', async () => {
    const cardInUse = new ApiError(409, 'Duplicate', { code: 'NFC_ALREADY_IN_USE' });
    mocks.linkNfc.mockRejectedValueOnce(cardInUse);
    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Link NFC card', harness.host ?? document.body).click();
    });

    const dialog = findDialog();
    const input = dialog.querySelector<HTMLInputElement>('input') as HTMLInputElement;
    setInputValue(input, '04:11:22:33');
    mocks.linkNfcState.isError = true;
    mocks.linkNfcState.error = cardInUse;

    await act(async () => {
      findButton('Link NFC card', dialog).click();
      await Promise.resolve();
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findDialog().textContent).toContain(
      'This NFC card is already linked to another account.',
    );

    mocks.linkNfcState.error = new ApiError(500, 'Server error', null);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findDialog().textContent).toContain('Could not update NFC card.');

    mocks.linkNfcState.isPending = true;
    render(<UserAccessTab relation="all" user={memberUser} />);
    const pendingDialog = findDialog();
    expect(findButton('Saving...', pendingDialog).disabled).toBe(true);
    const form = pendingDialog.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(mocks.linkNfc).toHaveBeenCalledTimes(1);

    mocks.linkNfcState.isPending = false;
    render(<UserAccessTab relation="all" user={memberUser} />);
    act(() => {
      findButton('Cancel', findDialog()).click();
    });
    expect(mocks.linkNfcReset).toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => {
      findButton('Link NFC card', harness.host ?? document.body).click();
    });
    const closeBtn = findDialog().querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    act(() => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('handles NFC unlink success, 403 none-linked notice, generic failure, pending, and split grants', async () => {
    mocks.unlinkNfc.mockResolvedValueOnce(undefined);
    render(<UserAccessTab relation="all" user={memberUser} />);

    await act(async () => {
      findButton('Unlink NFC card', harness.host ?? document.body).click();
      await Promise.resolve();
    });
    expect(harness.host?.textContent).toContain('NFC card unlinked.');

    mocks.unlinkNfc.mockRejectedValueOnce(
      new ApiError(403, 'No saved NFC.', { code: 'NO_SAVED_NFC', message: 'No saved NFC.' }),
    );
    await act(async () => {
      findButton('Unlink NFC card', harness.host ?? document.body).click();
      await Promise.resolve();
    });
    expect(harness.host?.textContent).toContain('No NFC card is linked to this account.');

    mocks.unlinkNfc.mockRejectedValueOnce(
      new ApiError(403, 'Forbidden', { code: 'FORBIDDEN', message: 'Forbidden' }),
    );
    await act(async () => {
      findButton('Unlink NFC card', harness.host ?? document.body).click();
      await Promise.resolve();
    });
    expect(harness.host?.textContent).toContain('Could not update NFC card.');

    mocks.unlinkNfc.mockRejectedValueOnce(new ApiError(500, 'Server error', null));
    await act(async () => {
      findButton('Unlink NFC card', harness.host ?? document.body).click();
      await Promise.resolve();
    });
    expect(harness.host?.textContent).toContain('Could not update NFC card.');

    mocks.unlinkNfcState.isPending = true;
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findButton('Unlink NFC card', harness.host ?? document.body).disabled).toBe(true);

    mocks.unlinkNfcState.isPending = false;
    setPermissions([
      { action: 'delete', relation: 'all', resource: 'Authenticator', attributes: ['nfcCode'] },
    ]);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(queryButton('Link NFC card', harness.host ?? document.body)).toBeUndefined();
    expect(queryButton('Unlink NFC card', harness.host ?? document.body)).toBeDefined();

    setPermissions([
      { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['nfcCode'] },
    ]);
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(queryButton('Link NFC card', harness.host ?? document.body)).toBeDefined();
    expect(queryButton('Unlink NFC card', harness.host ?? document.body)).toBeUndefined();
  });
});

describe('UserAccessTab local password dialog', () => {
  it('shows local password only for LOCAL_USER and LOCAL_ADMIN when permitted', () => {
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(queryButton('Set local password', harness.host ?? document.body)).toBeUndefined();

    render(<UserAccessTab relation="all" user={organUser} />);
    expect(queryButton('Set local password', harness.host ?? document.body)).toBeUndefined();

    render(<UserAccessTab relation="all" user={invoiceUser} />);
    expect(queryButton('Set local password', harness.host ?? document.body)).toBeUndefined();

    render(<UserAccessTab relation="all" user={localUser} />);
    expect(queryButton('Set local password', harness.host ?? document.body)).toBeDefined();

    render(<UserAccessTab relation="all" user={localAdminUser} />);
    expect(queryButton('Set local password', harness.host ?? document.body)).toBeDefined();

    setPermissions([
      { action: 'update', relation: 'all', resource: 'Authenticator', attributes: ['pin'] },
    ]);
    render(<UserAccessTab relation="all" user={localUser} />);
    expect(queryButton('Set local password', harness.host ?? document.body)).toBeUndefined();
  });

  it('validates weak password, saves strong password, and handles error, pending, cancel, and close', async () => {
    mocks.setLocalPassword.mockResolvedValueOnce(undefined);
    render(<UserAccessTab relation="all" user={localUser} />);

    act(() => {
      findButton('Set local password', harness.host ?? document.body).click();
    });

    const dialog = findDialog();
    const input = dialog.querySelector<HTMLInputElement>('input') as HTMLInputElement;
    setInputValue(input, 'weak');
    await act(async () => {
      findButton('Save changes', dialog).click();
      await Promise.resolve();
    });
    expect(dialog.textContent).toContain(
      'Use at least 8 characters with uppercase, lowercase, a number, and a symbol.',
    );
    expect(mocks.setLocalPassword).not.toHaveBeenCalled();

    setInputValue(input, 'StrongP@ss1');
    await act(async () => {
      findButton('Save changes', dialog).click();
      await Promise.resolve();
    });
    expect(mocks.setLocalPassword).toHaveBeenCalledWith({
      path: { id: 43 },
      body: { password: 'StrongP@ss1' },
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(harness.host?.textContent).toContain('Local password updated.');

    mocks.setLocalPassword.mockRejectedValueOnce(new ApiError(500, 'Boom', null));
    act(() => {
      findButton('Set local password', harness.host ?? document.body).click();
    });
    const errorDialog = findDialog();
    setInputValue(
      errorDialog.querySelector<HTMLInputElement>('input') as HTMLInputElement,
      'StrongP@ss1',
    );
    mocks.setLocalPasswordState.isError = true;
    await act(async () => {
      findButton('Save changes', errorDialog).click();
      await Promise.resolve();
    });
    render(<UserAccessTab relation="all" user={localUser} />);
    expect(findDialog().textContent).toContain('Could not update local password.');

    mocks.setLocalPasswordState.isPending = true;
    render(<UserAccessTab relation="all" user={localUser} />);
    const pendingDialog = findDialog();
    expect(findButton('Saving...', pendingDialog).disabled).toBe(true);
    const form = pendingDialog.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(mocks.setLocalPassword).toHaveBeenCalledTimes(2);

    mocks.setLocalPasswordState.isPending = false;
    render(<UserAccessTab relation="all" user={localUser} />);
    act(() => {
      findButton('Cancel', findDialog()).click();
    });
    expect(mocks.setLocalPasswordReset).toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => {
      findButton('Set local password', harness.host ?? document.body).click();
    });
    const closeBtn = findDialog().querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    act(() => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('UserAccessTab API key dialogs', () => {
  it('generates an API key, copies to clipboard, handles clipboard failure, and resets on close', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    mocks.generateApiKey.mockResolvedValueOnce({ key: 'secret-api-key-123' });

    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Generate new API key', harness.host ?? document.body).click();
    });

    const confirmDialog = findDialog();
    expect(confirmDialog.textContent).toContain('Generate a new API key?');

    await act(async () => {
      findButton('Generate new API key', confirmDialog).click();
      await Promise.resolve();
    });

    const revealedDialog = findDialog();
    const keyInput = revealedDialog.querySelector<HTMLInputElement>('input[readonly]');
    expect(keyInput?.value).toBe('secret-api-key-123');

    await act(async () => {
      findButton('Copy key', revealedDialog).click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith('secret-api-key-123');
    expect(findDialog().textContent).toContain('Copied');

    await act(async () => {
      findButton('Copied', findDialog()).click();
      await Promise.resolve();
    });
    expect(findDialog().textContent).toContain('Copy key');

    const closeBtn = findDialog().querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    act(() => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.generateApiKeyReset).toHaveBeenCalled();

    act(() => {
      findButton('Generate new API key', harness.host ?? document.body).click();
    });
    expect(findDialog().querySelector('input[readonly]')).toBeNull();
    act(() => {
      findButton('Cancel', findDialog()).click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('handles generate API key error and pending state', async () => {
    mocks.generateApiKey.mockRejectedValueOnce(new ApiError(500, 'Boom', null));
    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Generate new API key', harness.host ?? document.body).click();
    });

    mocks.generateApiKeyState.isError = true;
    await act(async () => {
      findButton('Generate new API key', findDialog()).click();
      await Promise.resolve();
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findDialog().textContent).toContain('Could not update API key.');

    mocks.generateApiKeyState.isPending = true;
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findButton('Saving...', findDialog()).disabled).toBe(true);
  });

  it('revokes API key with cancel, error, pending, and confirm paths', async () => {
    mocks.revokeApiKey
      .mockRejectedValueOnce(new ApiError(500, 'Boom', null))
      .mockResolvedValueOnce(undefined);
    render(<UserAccessTab relation="all" user={memberUser} />);

    act(() => {
      findButton('Revoke API key', harness.host ?? document.body).click();
    });
    expect(findDialog().textContent).toContain('Revoke API key?');

    act(() => {
      findButton('Cancel', findDialog()).click();
    });
    expect(mocks.revokeApiKeyReset).toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => {
      findButton('Revoke API key', harness.host ?? document.body).click();
    });
    mocks.revokeApiKeyState.isError = true;
    await act(async () => {
      findButton('Revoke API key', findDialog()).click();
      await Promise.resolve();
    });
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findDialog().textContent).toContain('Could not update API key.');

    mocks.revokeApiKeyState.isPending = true;
    render(<UserAccessTab relation="all" user={memberUser} />);
    expect(findButton('Saving...', findDialog()).getAttribute('aria-disabled')).toBe('true');

    mocks.revokeApiKeyState.isPending = false;
    mocks.revokeApiKeyState.isError = false;
    render(<UserAccessTab relation="all" user={memberUser} />);
    const closeBtn = findDialog().querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    act(() => {
      closeBtn?.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => {
      findButton('Revoke API key', harness.host ?? document.body).click();
    });
    await act(async () => {
      findButton('Revoke API key', findDialog()).click();
      await Promise.resolve();
    });
    expect(mocks.revokeApiKey).toHaveBeenLastCalledWith({ path: { id: 42 } });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(harness.host?.textContent).toContain('API key revoked.');
  });

  it.each([
    ['Set PIN', memberUser, mocks.setPinState],
    ['Link NFC card', memberUser, mocks.linkNfcState],
    ['Set local password', localUser, mocks.setLocalPasswordState],
    ['Generate new API key', memberUser, mocks.generateApiKeyState],
    ['Revoke API key', memberUser, mocks.revokeApiKeyState],
  ])('keeps the "%s" dialog open while its request runs', (action, user, state) => {
    render(<UserAccessTab relation="all" user={user} />);
    act(() => findButton(action, harness.host!).click());
    state.isPending = true;
    render(<UserAccessTab relation="all" user={user} />);

    expect(findButton('Cancel', findDialog()).disabled).toBe(true);
    act(() => findDialog().querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
    act(() => {
      findDialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    state.isPending = false;
    render(<UserAccessTab relation="all" user={user} />);
    act(() => findDialog().querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});
