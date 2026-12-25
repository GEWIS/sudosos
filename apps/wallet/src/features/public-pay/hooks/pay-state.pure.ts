import {
  ApiError,
  paymentRequestFailure,
  type CheckoutState,
  type PublicPaymentRequestResponse,
} from '@sudosos/api';
import type { PaymentIntentResult } from '@stripe/stripe-js';

export interface PayPageInput {
  request: PublicPaymentRequestResponse | undefined;
  error: unknown;
  hasCheckout: boolean;
  checkoutState: CheckoutState | undefined;
  isUnderway: boolean;
  isWatchOver: boolean;
  isCheckFailed: boolean;
}

export type RequestState =
  | { kind: 'ready'; isRetry: boolean }
  | { kind: 'checking' | 'check-failed' | 'paid' | 'cancelled' | 'expired' }
  | { kind: 'underway'; isReceived: boolean; isWatchOver: boolean };

export type MissingState = { kind: 'loading' | 'not-found' | 'unavailable' | 'failed' };

export type PayPageState = (RequestState & { request: PublicPaymentRequestResponse }) | MissingState;

export type StartProblem = 'in-progress' | 'blocked' | 'not-online' | 'unavailable' | 'form-blocked' | 'not-started';

function isPaymentUnavailable(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || paymentRequestFailure(error).kind === 'not-enabled');
}

function missingState(error: unknown): MissingState {
  if (!error) return { kind: 'loading' };
  if (isPaymentUnavailable(error)) return { kind: 'unavailable' };
  const failure = paymentRequestFailure(error);
  const isUnknownLink = failure.kind === 'code' && failure.code === 'PAYMENT_REQUEST_NOT_FOUND';
  return { kind: isUnknownLink ? 'not-found' : 'failed' };
}

function requestState(
  { status }: PublicPaymentRequestResponse,
  { hasCheckout, checkoutState, isUnderway, isWatchOver, isCheckFailed }: PayPageInput,
): RequestState {
  if (status === 'PAID') return { kind: 'paid' };
  if (status === 'CANCELLED') return { kind: 'cancelled' };
  if (hasCheckout && checkoutState === undefined) return { kind: isCheckFailed ? 'check-failed' : 'checking' };
  if (isUnderway) return { kind: 'underway', isReceived: checkoutState === 'succeeded', isWatchOver };
  if (status === 'EXPIRED') return { kind: 'expired' };
  return { kind: 'ready', isRetry: hasCheckout };
}

export function payPageState(input: PayPageInput): PayPageState {
  const { request, error } = input;
  return request ? { ...requestState(request, input), request } : missingState(error);
}

export function readCheckoutState({ paymentIntent, error }: PaymentIntentResult): CheckoutState {
  if (error) {
    if (error.type === 'invalid_request_error') return 'open';
    throw new Error(error.message ?? error.type);
  }
  if (paymentIntent.status === 'succeeded') return 'succeeded';
  return paymentIntent.status === 'processing' || paymentIntent.status === 'requires_capture' ? 'processing' : 'open';
}

export function startProblem(error: unknown): StartProblem {
  if (!(error instanceof ApiError)) return 'form-blocked';
  if (isPaymentUnavailable(error)) return 'unavailable';
  const failure = paymentRequestFailure(error);
  switch (failure.kind === 'code' ? failure.code : undefined) {
    case 'PAYMENT_IN_PROGRESS':
      return 'in-progress';
    case 'USER_INACTIVE':
      return 'blocked';
    case 'INVALID_BENEFICIARY':
      return 'not-online';
    default:
      return 'not-started';
  }
}

export function formatExpiry(expiresAt: string, language: string) {
  return new Intl.DateTimeFormat(language, {
    dateStyle: 'long',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(expiresAt));
}
