// @vitest-environment happy-dom
import { setTimeout as pause } from 'node:timers/promises';
import { createSudososQueryClient, SudososApiProvider } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWalletRouter } from '../../../router';
import { createMemoryHistory } from '@tanstack/react-router';
import walletEn from '../../../locales/en.json';
import walletNl from '../../../locales/nl.json';
import { readCheckoutSecret, rememberCheckoutSecret } from '../../../lib/checkout-secret';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PayLink } from './PublicPayView';

const stripe = vi.hoisted(() => ({ load: vi.fn(), retrieve: vi.fn(), confirm: vi.fn() }));
vi.mock('@stripe/stripe-js/pure', () => ({ loadStripe: stripe.load }));

const UUID = '3f0c1f2e-8a55-4b0e-9d5c-2f1f4f1d7a10';
const SECRET = 'pi_1_secret_a';
const i18n = createSudososI18n({ en: walletEn, nl: walletNl }, { en: { 'public-pay': en }, nl: { 'public-pay': nl } });

let host: HTMLDivElement;
let root: Root;
let status: string;
let start: () => Response;
let calls: string[];

const json = (body: unknown, code = 200) =>
  new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });
const refusal = (code: number, name: string) => () => json({ code: name, message: name }, code);
const intent = (value: string) => ({ paymentIntent: { status: value } });

const settle = () => act(() => pause(20));
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((candidate) => candidate.textContent === name);
const press = async (name: string) => {
  await act(async () => button(name)!.click());
  await settle();
};
const starts = () => calls.filter((call) => call.startsWith('POST'));

async function open() {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={null} queryClient={createSudososQueryClient()}>
          <PayLink uuid={UUID} />
        </SudososApiProvider>
      </I18nextProvider>,
    ),
  );
  await settle();
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  status = 'PENDING';
  calls = [];
  start = () => json({ clientSecret: SECRET });
  stripe.load.mockResolvedValue({
    elements: () => ({ create: () => ({ mount: vi.fn(), destroy: vi.fn() }) }),
    confirmPayment: stripe.confirm,
    retrievePaymentIntent: stripe.retrieve,
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (input: Request | string, init?: RequestInit) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    calls.push(`${request.method} ${pathname.split('/v1')[1]}`);
    if (pathname.endsWith('/stripe/public')) return json({ publicKey: 'pk_test' });
    if (pathname.endsWith('/start')) return start();
    return json({
      uuid: UUID,
      forDisplayName: 'Anna B.',
      amount: { amount: 2500, currency: 'EUR', precision: 2 },
      expiresAt: '2027-01-08T13:00:00.000Z',
      description: 'Debt after membership ended',
      status,
    });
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

describe('paying a link', () => {
  it('reads the request once and starts nothing before Pay is pressed', async () => {
    await open();
    expect(host.textContent).toContain('Anna B.');
    expect(host.textContent).toContain('Debt after membership ended');
    expect(calls).toEqual([`GET /public/payment-requests/${UUID}`]);
    expect(stripe.load).not.toHaveBeenCalled();
  });

  it('starts one payment for a double press, and offers Pay again after closing the form', async () => {
    await open();
    await act(async () => {
      button('Pay €25.00')!.click();
      button('Pay €25.00')!.click();
    });
    await settle();
    expect(starts()).toHaveLength(1);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(button('Pay €25.00')?.disabled).toBe(false);
    expect(readCheckoutSecret(UUID)).toBeUndefined();
  });

  it('remembers the payment before Stripe confirms it, and returns to this link', async () => {
    let remembered: string | undefined;
    stripe.confirm.mockImplementation(() => {
      remembered = readCheckoutSecret(UUID);
      return new Promise(() => undefined);
    });
    await open();
    await press('Pay €25.00');
    await press('Confirm payment');
    expect(remembered).toBe(SECRET);
    expect(stripe.confirm.mock.calls[0]![0].confirmParams.return_url).toBe(`${window.location.origin}/pay/${UUID}`);
  });

  it('asks Stripe what happened after an interrupted confirm instead of offering a second payment', async () => {
    stripe.confirm.mockRejectedValue(new Error('offline'));
    stripe.retrieve.mockResolvedValue(intent('processing'));
    await open();
    await press('Pay €25.00');
    await press('Confirm payment');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('Your payment is being processed');
    expect(button('Pay €25.00')).toBeUndefined();
  });

  it('shows the cancelled request when its payment was cancelled while the form was open', async () => {
    stripe.confirm.mockResolvedValue({
      error: { type: 'invalid_request_error', payment_intent: { status: 'canceled' } },
    });
    stripe.retrieve.mockResolvedValue(intent('canceled'));
    await open();
    await press('Pay €25.00');
    status = 'CANCELLED';
    await press('Confirm payment');
    expect(host.textContent).toContain('This payment request was cancelled');
    expect(button('Pay €25.00')).toBeUndefined();
  });

  it('creates no payment when Stripe.js is blocked', async () => {
    stripe.load.mockRejectedValue(new Error('Failed to load Stripe.js'));
    await open();
    await press('Pay €25.00');
    expect(starts()).toEqual([]);
    expect(host.textContent).toContain('The payment form did not load');
    expect(button('Pay €25.00')?.disabled).toBe(false);
  });
});

describe('a start that is refused', () => {
  it('shows the cancelled request, not an error', async () => {
    await open();
    status = 'CANCELLED';
    start = refusal(409, 'INVALID_STATE_TRANSITION');
    await press('Pay €25.00');
    expect(host.textContent).toContain('This payment request was cancelled');
    expect(host.textContent).not.toContain('could not be started');
  });

  it.each([
    [409, 'USER_INACTIVE', 'This link cannot be paid now'],
    [400, 'INVALID_BENEFICIARY', 'This request cannot be paid online'],
  ])('answers %s %s with the treasurer and without Pay', async (code, name, title) => {
    start = refusal(code, name);
    await open();
    await press('Pay €25.00');
    expect(host.textContent).toContain(title);
    expect(host.querySelector('a[href^="mailto:"]')).not.toBeNull();
    expect(button('Pay €25.00')).toBeUndefined();
  });

  it('offers a check while another payment is processing, and Pay once that is over', async () => {
    start = refusal(409, 'PAYMENT_IN_PROGRESS');
    await open();
    await press('Pay €25.00');
    expect(host.textContent).toContain('A payment is already being processed');
    expect(button('Pay €25.00')).toBeUndefined();
    await press('Check again');
    expect(button('Pay €25.00')).toBeDefined();
  });
});

describe('coming back to a link', () => {
  beforeEach(() => rememberCheckoutSecret(UUID, SECRET));

  it('shows a processing payment without Pay', async () => {
    stripe.retrieve.mockResolvedValue(intent('processing'));
    await open();
    expect(host.textContent).toContain('Your payment is being processed');
    expect(button('Check again')).toBeDefined();
    expect(button('Pay €25.00')).toBeUndefined();
    expect(starts()).toEqual([]);
  });

  it('offers Pay again after a payment that did not complete', async () => {
    stripe.retrieve.mockResolvedValue(intent('requires_payment_method'));
    await open();
    expect(host.textContent).toContain('Your payment was not completed');
    expect(button('Pay €25.00')).toBeDefined();
  });

  it('retries a failed check, loading Stripe again', async () => {
    stripe.load.mockRejectedValueOnce(new Error('offline'));
    stripe.retrieve.mockResolvedValue(intent('succeeded'));
    await open();
    expect(host.textContent).toContain('Could not check your payment');
    expect(button('Pay €25.00')).toBeUndefined();
    await press('Check again');
    expect(host.textContent).toContain('Confirming your payment');
  });
});

it.each(['/pay/a-b', '/pay/not a uuid'])('opens %s without signing in', async (href) => {
  const router = createWalletRouter({ history: createMemoryHistory({ initialEntries: [encodeURI(href)] }) });
  await router.load();
  expect(router.state.location.pathname).toBe(href);
  expect(router.state.matches.at(-1)?.routeId).toBe('/public/pay/$id');
});
