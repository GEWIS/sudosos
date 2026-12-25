// @vitest-environment happy-dom
import type { Stripe, StripeElements } from '@stripe/stripe-js';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';
import { PaymentDialog, type PaymentDialogProps } from './PaymentDialog';

const i18n = createSudososI18n({ en, nl });
const confirmPayment = vi.fn();
const onClose = vi.fn();
const payment = {
  stripe: { confirmPayment } as unknown as Stripe,
  elements: { create: () => ({ mount: vi.fn(), destroy: vi.fn() }) } as unknown as StripeElements,
  returnUrl: 'https://wallet.test/pay/a',
  amount: 2500,
};

let host: HTMLDivElement;
let root: Root;
const render = (props: Partial<PaymentDialogProps> = {}) =>
  act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <PaymentDialog focus={vi.fn()} onClose={onClose} payment={payment} {...props} />
      </I18nextProvider>,
    ),
  );
const button = (name: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === name);
const confirm = () => act(async () => button('Confirm payment')?.click());
const refuse = (type: string, status?: string, message?: string) =>
  confirmPayment.mockResolvedValueOnce({ error: { type, message, payment_intent: status ? { status } : undefined } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('shows why a card was declined and lets the payer try another one in the same form', async () => {
  await render();
  refuse('card_error', 'requires_payment_method', 'Your card was declined.');
  await confirm();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Your card was declined.');
  expect(button('Confirm payment')?.disabled).toBe(false);

  confirmPayment.mockReturnValueOnce(new Promise(() => {}));
  await confirm();
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(confirmPayment).toHaveBeenCalledTimes(2);
});

it('offers a check instead of a second payment when the outcome is unknown', async () => {
  await render();
  confirmPayment.mockRejectedValueOnce(new Error('offline'));
  await confirm();
  expect(button('Confirm payment')).toBeUndefined();
  expect(document.querySelector('a')?.getAttribute('href')).toBe(payment.returnUrl);
});

it.each([
  ['closed', 'invalid_request_error', 'canceled'],
  ['unknown', 'api_connection_error', undefined],
])('hands a %s payment to the page that can look it up', async (outcome, type, status) => {
  const onInterrupted = vi.fn();
  await render({ onInterrupted });
  refuse(type, status);
  await confirm();
  expect(onInterrupted).toHaveBeenCalledExactlyOnceWith(outcome);
});

it('announces the confirmation before Stripe gets it, so a reload can always look it up', async () => {
  const order: string[] = [];
  confirmPayment.mockImplementation(() => {
    order.push('stripe');
    return new Promise(() => {});
  });
  await render({ onConfirm: () => order.push('remembered') });
  await confirm();
  expect(order).toEqual(['remembered', 'stripe']);
});

it('cannot be closed while Stripe is working on the payment', async () => {
  confirmPayment.mockReturnValue(new Promise(() => {}));
  await render();
  await confirm();
  await act(async () =>
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  expect(onClose).not.toHaveBeenCalled();
});
