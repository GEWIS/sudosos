// @vitest-environment happy-dom
import { ApiError } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Checkout } from './components/Checkout';
import walletEn from '../../locales/en.json';
import walletNl from '../../locales/nl.json';
import en from './locales/en.json';
import nl from './locales/nl.json';

const hooks = vi.hoisted(() => ({ user: vi.fn(), config: vi.fn(), deposit: vi.fn(), stripe: vi.fn() }));
vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useUser: hooks.user,
  useStripeConfig: hooks.config,
  useCreateDeposit: () => ({ mutateAsync: hooks.deposit, reset: vi.fn() }),
}));
vi.mock('@stripe/stripe-js/pure', () => ({ loadStripe: hooks.stripe }));

const i18n = createSudososI18n({ en: walletEn, nl: walletNl }, { en: { 'balance-and-topup': en }, nl: { 'balance-and-topup': nl } });
const refetchUser = vi.fn();
const refetchConfig = vi.fn();
const account = (active: boolean) => ({ data: { id: 1, active }, isSuccess: true, refetch: refetchUser });

let host: HTMLDivElement;
let root: Root;
const render = (balance: number) =>
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Checkout id={1} balance={balance} refresh={vi.fn()} />
      </I18nextProvider>,
    ),
  );
const field = () => host.querySelector('input');
const button = (name: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === name);
const press = (name: string) => act(async () => button(name)?.click());

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  hooks.user.mockReturnValue(account(true));
  hooks.config.mockReturnValue({
    data: {
      publicKey: 'pk_test_fixture',
      returnUrl: `${window.location.origin}/`,
      minTopupAmount: 1000,
      maxBalanceAmount: 15000,
    },
    refetch: refetchConfig,
  });
  hooks.deposit.mockResolvedValue({ id: 7, clientSecret: 'synthetic' });
  hooks.stripe.mockResolvedValue({ elements: () => ({ create: () => ({ mount: vi.fn(), destroy: vi.fn() }) }) });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('keeps the amount editable for an active account with a debt', () => {
  render(-833);
  expect(field()?.readOnly).toBe(false);
  expect(host.textContent).not.toContain('inactive');
});

it('fixes the amount to the exact debt for an inactive account, and follows the debt when it changes', () => {
  hooks.user.mockReturnValue(account(false));
  render(-833);
  expect(field()?.readOnly).toBe(true);
  expect(field()?.value).toBe('8.33');
  render(-933);
  expect(field()?.value).toBe('9.33');
});

it.each([0, 2500])('offers an inactive account with a balance of %s cents no top-up, whatever the Stripe settings do', (balance) => {
  hooks.user.mockReturnValue(account(false));
  hooks.config.mockReturnValue({ isError: true, refetch: refetchConfig });
  render(balance);
  expect(host.textContent).toBe('Your account is inactive, so you cannot add money.');
  expect(host.querySelectorAll('input, button')).toHaveLength(0);
});

it('shows the skeleton, not a form, until the account is known', () => {
  hooks.user.mockReturnValue({ isPending: true });
  render(2500);
  expect(host.querySelector('[data-testid="amount-skeleton"]')).not.toBeNull();
  expect(field()).toBeNull();
  expect(button('Top up')?.disabled).toBe(true);
});

it('offers a retry instead of a top-up when the account cannot be loaded, also with an older answer at hand', () => {
  hooks.user.mockReturnValue({ ...account(true), isSuccess: false, isError: true });
  render(2500);
  expect(host.textContent).toContain('Top-up unavailable');
  expect(field()).toBeNull();
  act(() => button('Retry checkout')?.click());
  expect(refetchUser).toHaveBeenCalledOnce();
});

it('replaces the editable amount once a refused payment shows that the account is inactive', async () => {
  hooks.deposit.mockRejectedValue(new ApiError(409, '', { code: 'USER_INACTIVE' }));
  render(-833);
  await press('Top up');
  expect(host.textContent).toContain('An inactive account can only pay off its exact debt');
  expect(host.textContent).not.toContain('Payment not confirmed');
  expect(refetchUser).toHaveBeenCalledOnce();
  hooks.user.mockReturnValue(account(false));
  render(-833);
  expect(field()?.readOnly).toBe(true);
  expect(button('Top up')?.disabled).toBe(false);
});

it('says that a payout request blocks the payment, and loads the account again', async () => {
  hooks.deposit.mockRejectedValue(new ApiError(409, '', { code: 'PAYOUT_REQUEST_OPEN' }));
  render(-833);
  await press('Top up');
  expect(host.textContent).toContain('You cannot top up while your payout request is open.');
  expect(host.textContent).not.toContain('Payment not confirmed');
  expect(refetchUser).toHaveBeenCalledOnce();
});

it('reopens the unpaid payment of an inactive account, because the server refuses a second one', async () => {
  hooks.user.mockReturnValue(account(false));
  render(-833);
  await press('Top up');
  await vi.waitFor(() => expect(button('Confirm payment')).toBeDefined());
  act(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await vi.waitFor(() => expect(button('Confirm payment')).toBeUndefined());
  await press('Top up');
  await vi.waitFor(() => expect(button('Confirm payment')).toBeDefined());
  expect(hooks.deposit).toHaveBeenCalledOnce();
});
