// @vitest-environment happy-dom
import { ApiError, type BalanceResponse, type UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditableUserFormValues } from '../hooks/users.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserBalanceCard } from './UserBalanceCard';
import { UserOverviewTab, type UserOverviewTabProps } from './UserOverviewTab';
import { WaiveFinesDialog } from './WaiveFinesDialog';

interface MutationState {
  isPending: boolean;
  isError: boolean;
  error?: unknown;
}

const mocks = vi.hoisted(() => ({
  waiveMutateAsync: vi.fn(),
  waiveReset: vi.fn(),
  waiveState: { isPending: false, isError: false },
  updateMutateAsync: vi.fn(),
  updateReset: vi.fn(),
  updateState: { isPending: false, isError: false } as MutationState,
  patchTypeMutateAsync: vi.fn(),
  patchTypeReset: vi.fn(),
  patchTypeState: { isPending: false, isError: false },
  deleteMutateAsync: vi.fn(),
  deleteReset: vi.fn(),
  deleteState: { isPending: false, isError: false },
  reopenMutateAsync: vi.fn(),
  reopenReset: vi.fn(),
  reopenState: { isPending: false, isError: false } as MutationState,
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useWaiveUserFines: () => ({
    mutateAsync: mocks.waiveMutateAsync,
    reset: mocks.waiveReset,
    isPending: mocks.waiveState.isPending,
    isError: mocks.waiveState.isError,
  }),
  useUpdateUser: () => ({
    mutateAsync: mocks.updateMutateAsync,
    reset: mocks.updateReset,
    isPending: mocks.updateState.isPending,
    isError: mocks.updateState.isError,
    error: mocks.updateState.error,
  }),
  usePatchUserType: () => ({
    mutateAsync: mocks.patchTypeMutateAsync,
    reset: mocks.patchTypeReset,
    isPending: mocks.patchTypeState.isPending,
    isError: mocks.patchTypeState.isError,
  }),
  useDeleteUser: () => ({
    mutateAsync: mocks.deleteMutateAsync,
    reset: mocks.deleteReset,
    isPending: mocks.deleteState.isPending,
    isError: mocks.deleteState.isError,
  }),
  useReopenUser: () => ({
    mutateAsync: mocks.reopenMutateAsync,
    reset: mocks.reopenReset,
    ...mocks.reopenState,
  }),
}));

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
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

function queryButton(label: string, container: ParentNode = document.body): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

function findInputByLabel(labelText: string, container: ParentNode = document.body): HTMLInputElement {
  const label = [...container.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const forId = label?.getAttribute('for');
  if (!forId) {
    throw new Error(`Label "${labelText}" not found`);
  }
  const input = container.querySelector<HTMLInputElement>(`[id="${forId}"]`);
  if (!input) {
    throw new Error(`Input for label "${labelText}" not found`);
  }
  return input;
}

function findSwitchByLabel(labelText: string, container: ParentNode = document.body): HTMLButtonElement {
  const label = [...container.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const forId = label?.getAttribute('for');
  if (!forId) {
    throw new Error(`Switch label "${labelText}" not found`);
  }
  const toggle = container.querySelector<HTMLButtonElement>(`[id="${forId}"]`);
  if (!toggle) {
    throw new Error(`Switch for label "${labelText}" not found`);
  }
  return toggle;
}

function makeBalance(overrides: Partial<BalanceResponse> = {}): BalanceResponse {
  return {
    id: 42,
    firstName: 'Ada',
    lastName: 'Lovelace',
    type: 'LOCAL_USER',
    active: true,
    deleted: false,
    date: '2026-04-01T10:00:00.000Z',
    amount: { amount: 750, currency: 'EUR', precision: 2 },
    nrFines: 0,
    lastTransactionDate: '2026-03-15T12:00:00.000Z',
    ...overrides,
  };
}

function makeUser(overrides: Partial<UserResponse> = {}): UserResponse {
  return {
    id: 42,
    firstName: 'Ada',
    lastName: 'Lovelace',
    nickname: 'Ace',
    email: 'ada@sudosos.nl',
    active: true,
    deleted: false,
    type: 'LOCAL_USER',
    ofAge: true,
    canGoIntoDebt: false,
    extensiveDataProcessing: true,
    expiryDate: '2027-01-15T00:00:00.000Z',
    updatedAt: '2026-04-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeOverviewProps(overrides: Partial<UserOverviewTabProps> = {}): UserOverviewTabProps {
  return {
    user: makeUser(),
    relation: 'all',
    balance: makeBalance({ amount: { amount: 0, currency: 'EUR', precision: 2 } }),
    canReadBalance: true,
    isSelf: false,
    canUpdateField: () => true,
    canConvertType: true,
    canDelete: true,
    canReopen: false,
    onDeleted: vi.fn(),
    onOutdated: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.waiveState = { isPending: false, isError: false };
  mocks.updateState = { isPending: false, isError: false };
  mocks.patchTypeState = { isPending: false, isError: false };
  mocks.deleteState = { isPending: false, isError: false };
  mocks.reopenState = { isPending: false, isError: false };
  mocks.waiveMutateAsync.mockResolvedValue(undefined);
  mocks.updateMutateAsync.mockResolvedValue(makeUser());
  mocks.patchTypeMutateAsync.mockResolvedValue(makeUser({ type: 'MEMBER' }));
  mocks.deleteMutateAsync.mockResolvedValue(undefined);
  mocks.reopenMutateAsync.mockResolvedValue(undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('UserBalanceCard', () => {
  it('renders loading skeletons without a EUR 0.00 placeholder', () => {
    render(
      <UserBalanceCard
        canWaive={true}
        isError={false}
        isPending={true}
        onOpenWaive={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(host.querySelector('[data-testid="balance-amount-skeleton"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="balance-last-tx-skeleton"]')).not.toBeNull();
    expect(host.textContent).not.toContain('0.00');
    expect(host.textContent).not.toContain('0,00');
    expect(host.querySelector('[data-testid="user-fines-section"]')).toBeNull();
  });

  it('renders error alert and calls onRetry when Try again is clicked', () => {
    const onRetry = vi.fn();
    render(
      <UserBalanceCard
        canWaive={false}
        isError={true}
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={onRetry}
      />,
    );

    expect(host.textContent).toContain('Could not load balance.');
    act(() => {
      findButton('Try again', host).click();
    });
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('renders loaded balance with no purchases and hides fines when grossCents is 0', () => {
    render(
      <UserBalanceCard
        balance={makeBalance({
          amount: { amount: 1250, currency: 'EUR', precision: 2 },
          lastTransactionDate: undefined,
          nrFines: 0,
        })}
        canWaive={true}
        isError={false}
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(host.querySelector('[data-testid="user-balance-amount"]')?.textContent).toContain('12.50');
    expect(host.textContent).toContain('No purchases yet');
    expect(host.querySelector('[data-testid="user-fines-section"]')).toBeNull();
  });

  it('renders unpaid fines breakdown and gates the Waive fines button by canWaive', () => {
    const onOpenWaive = vi.fn();
    const finedBalance = makeBalance({
      amount: { amount: -1000, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      fineWaived: { amount: 200, currency: 'EUR', precision: 2 },
      nrFines: 2,
      fineSince: '2026-02-01T10:00:00.000Z',
    });

    render(
      <UserBalanceCard
        balance={finedBalance}
        canWaive={true}
        isError={false}
        isPending={false}
        onOpenWaive={onOpenWaive}
        onRetry={vi.fn()}
      />,
    );

    const finesSection = host.querySelector('[data-testid="user-fines-section"]');
    expect(finesSection).not.toBeNull();
    expect(finesSection?.textContent).toContain('3.00');
    expect(finesSection?.textContent).toContain('of this balance is unpaid fines');
    expect(finesSection?.textContent).toContain('already waived');
    expect(finesSection?.textContent).toContain('2.00');

    act(() => {
      findButton('Waive fines', host).click();
    });
    expect(onOpenWaive).toHaveBeenCalledOnce();

    render(
      <UserBalanceCard
        balance={finedBalance}
        canWaive={false}
        isError={false}
        isPending={false}
        onOpenWaive={onOpenWaive}
        onRetry={vi.fn()}
      />,
    );
    expect(queryButton('Waive fines', host)).toBeUndefined();
    act(() => {
      findButton('View fine breakdown', host).click();
    });
    expect(onOpenWaive).toHaveBeenCalledTimes(2);
  });

  it('handles unparseable dates, missing balance without pending/error, and fines without waived or fineSince', () => {
    render(
      <UserBalanceCard
        canWaive={false}
        isError={false}
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(host.querySelector('[data-testid="user-balance-amount"]')).toBeNull();
    expect(host.textContent).toContain('No purchases yet');

    render(
      <UserBalanceCard
        balance={makeBalance({
          lastTransactionDate: 'not-a-date',
          fine: { amount: 250, currency: 'EUR', precision: 2 },
          fineWaived: undefined,
          fineSince: undefined,
          nrFines: 1,
        })}
        canWaive={false}
        isError={false}
        isPending={false}
        onOpenWaive={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(host.textContent).toContain('not-a-date');
    expect(host.textContent).not.toContain('already waived');
  });
});

describe('WaiveFinesDialog', () => {
  it('renders read-only fine breakdown with account credit and unparseable fineSince when canWaive is false', () => {
    const onOpenChange = vi.fn();
    const balance = makeBalance({
      amount: { amount: -350, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      fineSince: 'not-a-date',
      nrFines: 1,
    });

    render(
      <WaiveFinesDialog
        balance={balance}
        canWaive={false}
        onOpenChange={onOpenChange}
        open={true}
        userId={42}
      />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Unpaid fines');
    expect(dialog.textContent).toContain('Account credit');
    expect(dialog.textContent).toContain('1.50');
    expect(dialog.textContent).toContain('not-a-date');
    expect(queryButton('Waive fines', dialog)).toBeUndefined();

    act(() => {
      findButton('Close', dialog).click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('submits a full waiver and closes the dialog', async () => {
    const onOpenChange = vi.fn();
    const balance = makeBalance({
      amount: { amount: -1000, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      nrFines: 1,
    });

    render(
      <WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open={true} userId={42} />,
    );

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('5.00');
    expect(dialog?.textContent).not.toContain('already waived. Entering a new amount');

    await act(async () => {
      findButton('Waive fines', dialog!).click();
    });

    expect(mocks.waiveMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: {
        amount: {
          amount: 500,
          currency: 'EUR',
          precision: 2,
        },
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('submits a partial waiver, shows replacement warning when fineWaived > 0, and shows auto-clear note when balance + delta >= 0', async () => {
    const onOpenChange = vi.fn();
    const balance = makeBalance({
      amount: { amount: -150, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      fineWaived: { amount: 100, currency: 'EUR', precision: 2 },
      nrFines: 2,
    });

    render(
      <WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open={true} userId={42} />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('is already waived. Entering a new amount replaces');

    const input = findInputByLabel('Total waived amount (EUR)', dialog);
    setInputValue(input, '3.00');

    expect(dialog.textContent).toContain(
      'This waiver brings the balance to EUR 0.00 or higher, which automatically clears the remaining fine group.',
    );

    await act(async () => {
      findButton('Waive fines', dialog).click();
    });

    expect(mocks.waiveMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: {
        amount: {
          amount: 300,
          currency: 'EUR',
          precision: 2,
        },
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('rejects invalid and excess partial waiver amounts without calling the API', async () => {
    const balance = makeBalance({
      amount: { amount: -1000, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      nrFines: 1,
    });

    render(
      <WaiveFinesDialog balance={balance} onOpenChange={vi.fn()} open={true} userId={42} />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const input = findInputByLabel('Total waived amount (EUR)', dialog);

    setInputValue(input, '0');
    await act(async () => {
      findButton('Waive fines', dialog).click();
    });
    expect(dialog.textContent).toContain('Enter an amount between EUR 0.01 and the total unpaid fines.');
    expect(mocks.waiveMutateAsync).not.toHaveBeenCalled();

    setInputValue(input, '6.00');
    await act(async () => {
      findButton('Waive fines', dialog).click();
    });
    expect(dialog.textContent).toContain('Enter an amount between EUR 0.01 and the total unpaid fines.');
    expect(mocks.waiveMutateAsync).not.toHaveBeenCalled();

    setInputValue(input, 'abc');
    await act(async () => {
      findButton('Waive fines', dialog).click();
    });
    expect(mocks.waiveMutateAsync).not.toHaveBeenCalled();
  });

  it('surfaces waive errors, handles pending guard, supports cancel, and hides content when closed', async () => {
    const onOpenChange = vi.fn();
    const balance = makeBalance({
      amount: { amount: -1000, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      nrFines: 1,
    });

    render(
      <WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open={false} userId={42} />,
    );
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    mocks.waiveMutateAsync.mockRejectedValueOnce(new Error('waive failed'));
    render(
      <WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open={true} userId={42} />,
    );
    const dialog = document.body.querySelector('[role="dialog"]')!;
    await act(async () => {
      findButton('Waive fines', dialog).click();
    });
    expect(onOpenChange).not.toHaveBeenCalled();

    mocks.waiveState.isError = true;
    render(
      <WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open={true} userId={42} />,
    );
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not waive fines. Try again.',
    );

    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    mocks.waiveMutateAsync.mockClear();
    mocks.waiveState = { isPending: true, isError: false };
    render(
      <WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open={true} userId={42} />,
    );
    const pendingDialog = document.body.querySelector('[role="dialog"]')!;
    expect(findButton('Waiving...', pendingDialog).disabled).toBe(true);
    await act(async () => {
      pendingDialog.querySelector('form')!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(mocks.waiveMutateAsync).not.toHaveBeenCalled();
  });

  it('cannot be closed while the waiver is sent', async () => {
    const onOpenChange = vi.fn();
    let finish: () => void = () => undefined;
    mocks.waiveMutateAsync.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const balance = makeBalance({ fine: { amount: 500, currency: 'EUR', precision: 2 }, nrFines: 1 });
    render(<WaiveFinesDialog balance={balance} onOpenChange={onOpenChange} open userId={42} />);
    const dialog = document.body.querySelector('[role="dialog"]')!;
    await act(async () => findButton('Waive fines', dialog).click());
    const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
    act(() => close.click());
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => finish());
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});

describe('UserOverviewTab', () => {
  it('renders read-only text for non-editable fields and sends only changed permitted keys', async () => {
    const canUpdateField = (field: keyof EditableUserFormValues) => field === 'active';
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          canUpdateField,
          canConvertType: false,
          canDelete: false,
        })}
      />,
    );

    expect(host.querySelector('[data-testid="readonly-firstName"]')?.textContent).toBe('Ada');
    expect(host.querySelector('[data-testid="readonly-email"]')?.textContent).toBe('ada@sudosos.nl');
    expect(host.querySelectorAll('input:not([type="checkbox"])')).toHaveLength(0);
    expect(findSwitchByLabel('18+', host).disabled).toBe(true);
    expect(findSwitchByLabel('Active', host).disabled).toBe(false);
    expect(host.textContent).not.toContain('Account actions');

    const saveButton = findButton('Save changes', host);
    expect(saveButton.disabled).toBe(true);

    act(() => {
      findSwitchByLabel('Active', host).click();
    });
    expect(saveButton.disabled).toBe(false);

    await act(async () => {
      saveButton.click();
    });

    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { active: false },
    });
    expect(host.textContent).toContain('Changes saved.');
  });

  it('sends only changed fields, clears nickname, warns on disabling consent, and never sends deleted', async () => {
    render(<UserOverviewTab {...makeOverviewProps()} />);

    const saveButton = findButton('Save changes', host);
    expect(saveButton.disabled).toBe(true);

    setInputValue(findInputByLabel('Nickname', host), '');
    act(() => {
      findSwitchByLabel('Extensive data processing', host).click();
    });

    expect(host.textContent).toContain(
      "Turning off extensive data processing erases this account's Wrapped data.",
    );

    await act(async () => {
      saveButton.click();
    });

    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { nickname: '', extensiveDataProcessing: false },
    });
    const sentBody = mocks.updateMutateAsync.mock.calls[0]?.[0]?.body as Record<string, unknown>;
    expect(sentBody).not.toHaveProperty('deleted');
  });

  it('allows ORGAN with empty email to toggle productSelfService without email validation failure', async () => {
    const organUser = makeUser({
      id: 77,
      type: 'ORGAN',
      firstName: 'BAC',
      lastName: '',
      nickname: undefined,
      email: '',
      productSelfService: false,
      expiryDate: '2027-01-01T00:00:00.000Z',
    });

    render(<UserOverviewTab {...makeOverviewProps({ user: organUser })} />);

    expect(host.querySelector('input[placeholder="dd/mm/yyyy"]')).toBeNull();

    act(() => {
      findSwitchByLabel('Organ product self-service', host).click();
    });

    await act(async () => {
      findButton('Save changes', host).click();
    });

    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 77 },
      body: { productSelfService: true },
    });
  });

  it('rejects expiry date more than 18 months ahead without calling the API', async () => {
    const farFuture = new Date();
    farFuture.setMonth(farFuture.getMonth() + 20);
    const farFutureValue = `${farFuture.getFullYear()}-${String(farFuture.getMonth() + 1).padStart(2, '0')}-${String(farFuture.getDate()).padStart(2, '0')}`;

    render(<UserOverviewTab {...makeOverviewProps()} />);

    setInputValue(findInputByLabel('Expiry date', host), farFutureValue);

    await act(async () => {
      findButton('Save changes', host).click();
    });

    expect(host.textContent).toContain('Expiry date cannot be more than 18 months in the future.');
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();
  });

  it('gates and confirms MEMBER to LOCAL_USER and LOCAL_USER to MEMBER conversions', async () => {
    const memberWithoutEmail = makeUser({
      type: 'MEMBER',
      email: '',
      memberId: 7702,
      expiryDate: '2027-01-01T00:00:00.000Z',
    });
    render(<UserOverviewTab {...makeOverviewProps({ user: memberWithoutEmail })} />);

    expect(host.querySelector('input[placeholder="dd/mm/yyyy"]')).toBeNull();
    expect(findButton('Convert to Local user', host).disabled).toBe(true);
    expect(host.textContent).toContain('Add an email address before converting the account type.');

    const memberWithEmail = makeUser({
      type: 'MEMBER',
      email: 'member@gewis.nl',
      memberId: 7702,
    });
    render(<UserOverviewTab {...makeOverviewProps({ user: memberWithEmail })} />);

    act(() => {
      findButton('Convert to Local user', host).click();
    });
    const toLocalDialog = document.body.querySelector('[role="dialog"]')!;
    expect(toLocalDialog.textContent).toContain('from Member to Local user');

    await act(async () => {
      findButton('Convert to Local user', toLocalDialog).click();
    });
    expect(mocks.patchTypeMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { userType: 'LOCAL_USER' },
    });

    const unlinkedLocal = makeUser({
      type: 'LOCAL_USER',
      email: 'local@sudosos.nl',
      memberId: undefined,
    });
    render(<UserOverviewTab {...makeOverviewProps({ user: unlinkedLocal })} />);

    expect(findButton('Convert to Member', host).disabled).toBe(true);
    expect(host.textContent).toContain('No GEWIS member number is linked to this account.');

    const linkedLocal = makeUser({
      type: 'LOCAL_USER',
      email: 'local@sudosos.nl',
      memberId: 7702,
    });
    render(<UserOverviewTab {...makeOverviewProps({ user: linkedLocal })} />);

    act(() => {
      findButton('Convert to Member', host).click();
    });
    const toMemberDialog = document.body.querySelector('[role="dialog"]')!;
    expect(toMemberDialog.textContent).toContain('Any local password will be removed.');

    await act(async () => {
      findButton('Convert to Member', toMemberDialog).click();
    });
    expect(mocks.patchTypeMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { userType: 'MEMBER' },
    });
  });

  it('gates deletion on self, unknown balance, non-zero balance, and confirms zero-balance deletion via DELETE', async () => {
    render(<UserOverviewTab {...makeOverviewProps({ isSelf: true })} />);
    expect(findButton('Delete account', host).disabled).toBe(true);
    expect(host.textContent).toContain('You cannot delete your own account.');

    render(
      <UserOverviewTab
        {...makeOverviewProps({
          isSelf: false,
          canReadBalance: false,
          balance: undefined,
        })}
      />,
    );
    expect(findButton('Delete account', host).disabled).toBe(true);
    expect(host.textContent).toContain('Check that balance is EUR 0.00 before deleting.');

    render(
      <UserOverviewTab
        {...makeOverviewProps({
          isSelf: false,
          canReadBalance: true,
          balance: makeBalance({ amount: { amount: 500, currency: 'EUR', precision: 2 } }),
        })}
      />,
    );
    expect(findButton('Delete account', host).disabled).toBe(true);
    expect(host.textContent).toContain('Balance must be EUR 0.00 before deleting.');

    const onDeleted = vi.fn();
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          isSelf: false,
          canReadBalance: true,
          balance: makeBalance({ amount: { amount: 0, currency: 'EUR', precision: 2 } }),
          onDeleted,
        })}
      />,
    );

    const deleteTrigger = findButton('Delete account', host);
    expect(deleteTrigger.disabled).toBe(false);
    act(() => {
      deleteTrigger.click();
    });

    const deleteDialog = document.body.querySelector('[role="dialog"]')!;
    expect(deleteDialog.textContent).toContain('Delete Ada "Ace" Lovelace?');

    await act(async () => {
      findButton('Delete account', deleteDialog).click();
    });

    expect(mocks.deleteMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
    });
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();
    expect(onDeleted).toHaveBeenCalledOnce();
  });

  it('keeps the delete and convert dialogs open while their request runs', () => {
    const props = makeOverviewProps({ user: makeUser({ memberId: 7702 }) });
    const dialog = () => document.body.querySelector('[role="dialog"]');
    const pressClose = () =>
      act(() => dialog()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());

    render(<UserOverviewTab {...props} />);
    act(() => findButton('Delete account', host).click());
    mocks.deleteState = { isPending: true, isError: false };
    render(<UserOverviewTab {...props} />);
    pressClose();
    expect(dialog()).not.toBeNull();
    mocks.deleteState = { isPending: false, isError: false };
    render(<UserOverviewTab {...props} />);
    pressClose();
    expect(dialog()).toBeNull();

    act(() => findButton('Convert to Member', host).click());
    mocks.patchTypeState = { isPending: true, isError: false };
    render(<UserOverviewTab {...props} />);
    pressClose();
    expect(dialog()).not.toBeNull();
  });

  it('validates required firstName and email format on LOCAL_USER and surfaces save errors', async () => {
    render(<UserOverviewTab {...makeOverviewProps()} />);

    setInputValue(findInputByLabel('First name', host), '   ');
    setInputValue(findInputByLabel('Email', host), 'not-an-email');

    await act(async () => {
      findButton('Save changes', host).click();
    });

    expect(host.textContent).toContain('Enter a first name.');
    expect(host.textContent).toContain('Enter a valid email address.');
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();

    mocks.updateState.isError = true;
    mocks.updateMutateAsync.mockRejectedValueOnce(new Error('save failed'));
    setInputValue(findInputByLabel('First name', host), 'Grace');
    setInputValue(findInputByLabel('Email', host), 'grace@sudosos.nl');

    await act(async () => {
      findButton('Save changes', host).click();
    });

    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { firstName: 'Grace', email: 'grace@sudosos.nl' },
    });
    expect(host.textContent).toContain('Could not save changes. Check the fields and try again.');
  });

  it('explains why an account with a waiting payout request cannot be made active', () => {
    mocks.updateState = {
      isPending: false,
      isError: true,
      error: new ApiError(409, 'Refused.', { code: 'PAYOUT_REQUEST_OPEN' }),
    };
    render(<UserOverviewTab {...makeOverviewProps({ user: makeUser({ active: false }) })} />);
    expect(host.textContent).toContain(
      'It becomes active again when the request is cancelled or denied',
    );
    expect(host.textContent).not.toContain('Could not save changes.');
  });

  describe('reopening a deleted account', () => {
    const deleted = makeUser({ type: 'MEMBER', active: false, deleted: true });
    const props = makeOverviewProps({
      user: deleted,
      canUpdateField: () => false,
      canConvertType: false,
      canDelete: false,
      canReopen: true,
    });
    const dialog = () => document.body.querySelector('[role="dialog"]')!;

    it('says what comes back, sends nothing on cancel and reports the open account', async () => {
      render(<UserOverviewTab {...props} />);
      act(() => findButton('Reopen account', host).click());
      expect(dialog().textContent).toContain('Reopen Ada "Ace" Lovelace?');
      expect(dialog().textContent).toContain('The account comes back inactive.');
      expect(dialog().textContent).toContain('at the next GEWIS sign-in, at the nightly sync');
      expect(dialog().textContent).toContain('Going into debt stays off.');
      expect(dialog().textContent).toContain('An NFC card has to be linked again.');

      act(() => findButton('Cancel', dialog()).click());
      expect(dialog()).toBeNull();
      expect(mocks.reopenMutateAsync).not.toHaveBeenCalled();

      act(() => findButton('Reopen account', host).click());
      await act(async () => findButton('Reopen account', dialog()).click());
      expect(mocks.reopenMutateAsync).toHaveBeenCalledWith({ path: { id: 42 } });
      expect(dialog()).toBeNull();

      const open = { ...props, canReopen: false };
      render(<UserOverviewTab {...open} user={{ ...deleted, deleted: false }} />);
      expect(host.textContent).toContain('The account is open again. It is still inactive.');
      expect(queryButton('Reopen account')).toBeUndefined();

      render(<UserOverviewTab {...open} user={{ ...deleted, deleted: false, active: true }} />);
      expect(host.textContent).not.toContain('The account is open again.');
    });

    it('stays open while the request runs', () => {
      render(<UserOverviewTab {...props} />);
      act(() => findButton('Reopen account', host).click());
      mocks.reopenState = { isPending: true, isError: false };
      render(<UserOverviewTab {...props} />);
      expect(findButton('Reopening...', dialog()).disabled).toBe(true);
      act(() => dialog().querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
      expect(dialog()).not.toBeNull();
    });

    it('loads the account again when someone else already reopened it', async () => {
      const error = new ApiError(409, 'Refused.', { code: 'USER_NOT_DELETED' });
      const onOutdated = vi.fn();
      mocks.reopenMutateAsync.mockRejectedValueOnce(error);
      render(<UserOverviewTab {...props} onOutdated={onOutdated} />);
      act(() => findButton('Reopen account', host).click());
      await act(async () => findButton('Reopen account', dialog()).click());
      expect(onOutdated).toHaveBeenCalledOnce();

      mocks.reopenState = { isPending: false, isError: true, error };
      render(<UserOverviewTab {...props} canReopen={false} user={{ ...deleted, deleted: false }} />);
      expect(dialog().textContent).toContain('This account is already open.');
      expect(findButton('Reopen account', dialog()).disabled).toBe(true);
    });
  });

  it('validates max field lengths, clears field errors on edit, and resets updateUser error state', async () => {
    render(<UserOverviewTab {...makeOverviewProps()} />);

    setInputValue(findInputByLabel('First name', host), 'a'.repeat(65));
    setInputValue(findInputByLabel('Last name', host), 'b'.repeat(65));
    setInputValue(findInputByLabel('Nickname', host), 'c'.repeat(65));
    setInputValue(findInputByLabel('Email', host), `${'d'.repeat(55)}@sudosos.nl`);

    await act(async () => {
      findButton('Save changes', host).click();
    });

    const tooLongMatches = host.textContent?.match(/Use at most 64 characters\./g) ?? [];
    expect(tooLongMatches).toHaveLength(4);
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();

    setInputValue(findInputByLabel('First name', host), 'Ada');
    setInputValue(findInputByLabel('Last name', host), 'Byron');
    setInputValue(findInputByLabel('Nickname', host), 'Ace');
    setInputValue(findInputByLabel('Email', host), 'ada@sudosos.nl');

    expect(host.textContent).not.toContain('Use at most 64 characters.');

    mocks.updateState.isError = true;
    render(<UserOverviewTab {...makeOverviewProps()} />);
    setInputValue(findInputByLabel('Last name', host), 'King');
    expect(mocks.updateReset).toHaveBeenCalled();
  });

  it('enforces empty email rules for LOCAL_USER, MEMBER with or without email, and optional-email types', async () => {
    render(<UserOverviewTab {...makeOverviewProps()} />);

    setInputValue(findInputByLabel('Email', host), '   ');
    await act(async () => {
      findButton('Save changes', host).click();
    });
    expect(host.textContent).toContain('Enter an email address.');
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();

    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: makeUser({ id: 50, type: 'MEMBER', email: 'member@gewis.nl' }),
        })}
      />,
    );
    setInputValue(findInputByLabel('Email', host), '');
    await act(async () => {
      findButton('Save changes', host).click();
    });
    expect(host.textContent).toContain('Enter an email address.');
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();

    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: makeUser({ id: 51, type: 'MEMBER', email: undefined }),
        })}
      />,
    );
    setInputValue(findInputByLabel('First name', host), 'Updated');
    await act(async () => {
      findButton('Save changes', host).click();
    });
    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 51 },
      body: { firstName: 'Updated' },
    });

    mocks.updateMutateAsync.mockClear();
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: makeUser({ id: 52, type: 'INTEGRATION', email: '' }),
        })}
      />,
    );
    setInputValue(findInputByLabel('First name', host), 'SyncBot');
    await act(async () => {
      findButton('Save changes', host).click();
    });
    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 52 },
      body: { firstName: 'SyncBot' },
    });
  });

  it('toggles ofAge and canGoIntoDebt switches and respects empty-diff and pending submit guards', async () => {
    render(<UserOverviewTab {...makeOverviewProps()} />);

    const form = host.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();

    act(() => {
      findSwitchByLabel('18+', host).click();
      findSwitchByLabel('Allow negative balance', host).click();
    });

    await act(async () => {
      findButton('Save changes', host).click();
    });

    expect(mocks.updateMutateAsync).toHaveBeenCalledWith({
      path: { id: 42 },
      body: { ofAge: false, canGoIntoDebt: true },
    });

    mocks.updateMutateAsync.mockClear();
    mocks.updateState.isPending = true;
    render(<UserOverviewTab {...makeOverviewProps()} />);

    expect(findButton('Saving...', host).disabled).toBe(true);
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(mocks.updateMutateAsync).not.toHaveBeenCalled();
  });

  it('renders read-only fallbacks for empty fields, expiryDate, ORGAN self-service, and hides Save when nothing is editable', () => {
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: makeUser({
            id: 60,
            lastName: '',
            nickname: undefined,
            email: undefined,
            expiryDate: undefined,
            updatedAt: undefined,
          }),
          canUpdateField: () => false,
          canConvertType: false,
          canDelete: false,
        })}
      />,
    );

    expect(host.querySelector('[data-testid="readonly-firstName"]')?.textContent).toBe('Ada');
    expect(host.querySelector('[data-testid="readonly-lastName"]')?.textContent).toBe('-');
    expect(host.querySelector('[data-testid="readonly-nickname"]')?.textContent).toBe('-');
    expect(host.querySelector('[data-testid="readonly-email"]')?.textContent).toBe('-');
    expect(host.querySelector('[data-testid="readonly-expiryDate"]')?.textContent).toBe('-');
    expect(queryButton('Save changes', host)).toBeUndefined();

    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: makeUser({
            id: 61,
            type: 'ORGAN',
            productSelfService: true,
          }),
          canUpdateField: () => false,
          canConvertType: false,
          canDelete: false,
        })}
      />,
    );

    expect(findSwitchByLabel('Organ product self-service', host).disabled).toBe(true);
  });

  it('handles convert error, cancel reset, success status, and hides delete action when canDelete is false', async () => {
    const memberUser = makeUser({
      id: 70,
      type: 'MEMBER',
      email: 'member@gewis.nl',
      memberId: 7702,
    });
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: memberUser,
          canConvertType: true,
          canDelete: false,
        })}
      />,
    );

    expect(queryButton('Delete account', host)).toBeUndefined();

    act(() => {
      findButton('Convert to Local user', host).click();
    });
    const dialog = document.body.querySelector('[role="dialog"]')!;
    act(() => {
      findButton('Cancel', dialog).click();
    });
    expect(mocks.patchTypeReset).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    mocks.patchTypeMutateAsync.mockRejectedValueOnce(new Error('convert failed'));
    act(() => {
      findButton('Convert to Local user', host).click();
    });
    const errorDialog = document.body.querySelector('[role="dialog"]')!;
    await act(async () => {
      findButton('Convert to Local user', errorDialog).click();
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    mocks.patchTypeState.isError = true;
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: memberUser,
          canConvertType: true,
          canDelete: false,
        })}
      />,
    );
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not change account type. Try again.',
    );

    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(mocks.patchTypeReset).toHaveBeenCalledTimes(2);

    mocks.patchTypeState.isError = false;
    mocks.patchTypeMutateAsync.mockResolvedValueOnce(makeUser({ id: 70, type: 'LOCAL_USER' }));
    render(
      <UserOverviewTab
        {...makeOverviewProps({
          user: memberUser,
          canConvertType: true,
          canDelete: false,
        })}
      />,
    );
    act(() => {
      findButton('Convert to Local user', host).click();
    });
    await act(async () => {
      findButton('Convert to Local user', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(host.textContent).toContain('Account type updated.');
  });

  it('handles delete error and resets delete mutation state on cancel', async () => {
    const onDeleted = vi.fn();
    const props = makeOverviewProps({
      canConvertType: false,
      canDelete: true,
      onDeleted,
    });
    render(<UserOverviewTab {...props} />);

    act(() => {
      findButton('Delete account', host).click();
    });
    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(mocks.deleteReset).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    mocks.deleteMutateAsync.mockRejectedValueOnce(new Error('delete failed'));
    act(() => {
      findButton('Delete account', host).click();
    });
    await act(async () => {
      findButton('Delete account', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(onDeleted).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    mocks.deleteState.isError = true;
    render(<UserOverviewTab {...props} />);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Could not delete this account. Ensure the balance is EUR 0.00 and try again.',
    );

    act(() => {
      findButton('Cancel', document.body.querySelector('[role="dialog"]')!).click();
    });
    expect(mocks.deleteReset).toHaveBeenCalledTimes(2);
  });
});
