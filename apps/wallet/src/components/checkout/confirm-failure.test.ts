import type { StripeError } from '@stripe/stripe-js';
import { describe, expect, it } from 'vitest';
import { confirmFailure } from './confirm-failure.pure';

const error = (type: string, status?: string, message?: string) =>
  ({ type, message, ...(status ? { payment_intent: { status } } : {}) }) as unknown as StripeError;

describe('confirmFailure', () => {
  it('keeps the form open for details the payer still has to fill in', () => {
    expect(confirmFailure(error('validation_error'))).toEqual({ kind: 'incomplete' });
  });

  it('keeps a declined card retryable and passes on why the bank refused it', () => {
    expect(confirmFailure(error('card_error', 'requires_payment_method', 'Your card has insufficient funds.'))).toEqual({
      kind: 'declined',
      reason: 'Your card has insufficient funds.',
    });
    expect(confirmFailure(error('card_error'))).toEqual({ kind: 'declined', reason: undefined });
  });

  it('keeps a failed bank check retryable without showing the technical message', () => {
    expect(confirmFailure(error('invalid_request_error', 'requires_payment_method', 'payment_intent_x'))).toEqual({
      kind: 'declined',
      reason: undefined,
    });
  });

  it('recognises a payment that was cancelled while the form was open', () => {
    expect(confirmFailure(error('invalid_request_error', 'canceled'))).toEqual({ kind: 'closed' });
  });

  it.each([
    ['api_connection_error', undefined],
    ['api_error', undefined],
    ['invalid_request_error', undefined],
    ['invalid_request_error', 'processing'],
    ['invalid_request_error', 'succeeded'],
    ['card_error', 'succeeded'],
  ])('never calls %s with intent status %s a decline, because money may be on its way', (type, status) => {
    expect(confirmFailure(error(type, status))).toEqual({ kind: 'unknown' });
  });
});
