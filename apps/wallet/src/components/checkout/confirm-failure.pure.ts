import type { StripeError } from '@stripe/stripe-js';

export type ConfirmFailure =
  | { kind: 'incomplete' }
  | { kind: 'declined'; reason: string | undefined }
  | { kind: 'closed' }
  | { kind: 'unknown' };

export function confirmFailure(error: StripeError): ConfirmFailure {
  if (error.type === 'validation_error') return { kind: 'incomplete' };
  const isCardError = error.type === 'card_error';
  const status = error.payment_intent?.status;
  if (status === 'canceled') return { kind: 'closed' };
  if (status === 'requires_payment_method' || (isCardError && status === undefined)) {
    return { kind: 'declined', reason: isCardError ? error.message : undefined };
  }
  return { kind: 'unknown' };
}
