import { ApiError, type PublicPaymentRequestResponse } from '@sudosos/api';
import type { PaymentIntentResult } from '@stripe/stripe-js';
import { describe, expect, it } from 'vitest';
import { formatExpiry, payPageState, readCheckoutState, startProblem, type PayPageInput } from './pay-state.pure';

const request = (status: PublicPaymentRequestResponse['status']): PublicPaymentRequestResponse => ({
  uuid: 'a',
  forDisplayName: 'Anna B.',
  amount: { amount: 2500, currency: 'EUR', precision: 2 },
  expiresAt: '2027-01-08T13:00:00.000Z',
  status,
});
const input = (overrides: Partial<PayPageInput>): PayPageInput => ({
  request: request('PENDING'),
  error: null,
  hasCheckout: false,
  checkoutState: undefined,
  isUnderway: false,
  isWatchOver: false,
  isCheckFailed: false,
  ...overrides,
});
const kind = (overrides: Partial<PayPageInput>) => payPageState(input(overrides)).kind;
const intent = (status: string) => ({ paymentIntent: { status } }) as unknown as PaymentIntentResult;

describe('payPageState', () => {
  it.each([
    ['PENDING', 'ready'],
    ['PAID', 'paid'],
    ['CANCELLED', 'cancelled'],
    ['EXPIRED', 'expired'],
  ] as const)('shows a %s request as %s', (status, expected) => {
    expect(kind({ request: request(status) })).toBe(expected);
  });

  it('tells a wrong link apart from a backend without online payments', () => {
    const failed = (error: unknown) => kind({ request: undefined, error });
    expect(failed(new ApiError(404, '', { code: 'PAYMENT_REQUEST_NOT_FOUND' }))).toBe('not-found');
    expect(failed(new ApiError(401, '', { code: 'MISSING_TOKEN' }))).toBe('unavailable');
    expect(failed(new ApiError(404, '', '<pre>Cannot GET</pre>'))).toBe('unavailable');
    expect(failed(new ApiError(500, '', { code: 'INTERNAL_SERVER_ERROR' }))).toBe('failed');
    expect(failed(new ApiError(0, ''))).toBe('failed');
    expect(kind({ request: undefined })).toBe('loading');
  });

  it('never offers to pay before the outcome of an earlier payment is known', () => {
    expect(kind({ hasCheckout: true })).toBe('checking');
    expect(kind({ hasCheckout: true, isCheckFailed: true })).toBe('check-failed');
    expect(kind({ hasCheckout: true, checkoutState: 'processing', isUnderway: true })).toBe('underway');
    expect(kind({ hasCheckout: true, checkoutState: 'succeeded', isUnderway: true })).toBe('underway');
  });

  it('offers to pay again, and says why, after a payment that did not complete', () => {
    expect(payPageState(input({ hasCheckout: true, checkoutState: 'open' }))).toMatchObject({
      kind: 'ready',
      isRetry: true,
    });
    expect(payPageState(input({}))).toMatchObject({ kind: 'ready', isRetry: false });
  });

  it('lets the money at Stripe win from an expired request, but not from a paid or cancelled one', () => {
    const paidAtStripe = { hasCheckout: true, checkoutState: 'succeeded' } as const;
    expect(kind({ ...paidAtStripe, request: request('EXPIRED'), isUnderway: true })).toBe('underway');
    expect(kind({ ...paidAtStripe, request: request('PAID') })).toBe('paid');
    expect(kind({ ...paidAtStripe, request: request('CANCELLED') })).toBe('cancelled');
    expect(kind({ hasCheckout: true, checkoutState: 'open', request: request('EXPIRED') })).toBe('expired');
  });
});

describe('readCheckoutState', () => {
  it.each([
    ['succeeded', 'succeeded'],
    ['processing', 'processing'],
    ['requires_capture', 'processing'],
    ['requires_payment_method', 'open'],
    ['requires_action', 'open'],
    ['canceled', 'open'],
  ])('reads a %s intent as %s', (status, expected) => {
    expect(readCheckoutState(intent(status))).toBe(expected);
  });

  it('ignores a secret that Stripe does not know, but not an interrupted check', () => {
    const failure = (type: string) => ({ error: { type } }) as unknown as PaymentIntentResult;
    expect(readCheckoutState(failure('invalid_request_error'))).toBe('open');
    expect(() => readCheckoutState(failure('api_connection_error'))).toThrow();
  });
});

describe('startProblem', () => {
  it.each([
    [409, 'PAYMENT_IN_PROGRESS', 'in-progress'],
    [409, 'USER_INACTIVE', 'blocked'],
    [400, 'INVALID_BENEFICIARY', 'not-online'],
    [401, 'MISSING_TOKEN', 'unavailable'],
    [409, 'INVALID_STATE_TRANSITION', 'not-started'],
    [500, 'INTERNAL_SERVER_ERROR', 'not-started'],
    [0, undefined, 'not-started'],
  ])('reads %s %s as %s', (status, code, expected) => {
    expect(startProblem(new ApiError(status, '', { code }))).toBe(expected);
  });

  it('blames the payment form when Stripe.js itself did not load', () => {
    expect(startProblem(new Error('Failed to load Stripe.js'))).toBe('form-blocked');
  });
});

it('writes the expiry in Dutch time, whatever the clock of the payer', () => {
  expect(formatExpiry('2027-01-08T13:00:00.000Z', 'en')).toBe('January 8, 2027 at 14:00');
  expect(formatExpiry('2027-07-08T13:00:00.000Z', 'nl')).toBe('8 juli 2027 om 15:00');
});
