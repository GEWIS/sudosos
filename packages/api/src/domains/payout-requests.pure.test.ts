import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { PayoutRequestStatusResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import {
  formatPayoutReference,
  groupIban,
  isEligiblePayoutRequesterType,
  isValidIban,
  normalizeIban,
  payoutBankAccountFields,
  payoutErrorKey,
  sortStatusHistory,
} from './payout-requests.pure';

describe('payout request reference and history', () => {
  it('pads references to four digits and keeps longer ids whole', () => {
    expect(formatPayoutReference(12)).toBe('SDS-PR-0012');
    expect(formatPayoutReference(12345)).toBe('SDS-PR-12345');
  });

  it('sorts statuses by time, then by id, without changing the response', () => {
    const status = (id: number, createdAt: string, state: PayoutRequestStatusResponse['state']) => ({
      id,
      createdAt,
      updatedAt: createdAt,
      state,
    });
    const rows = [
      status(5, '2026-03-01T10:00:00.000Z', 'APPROVED'),
      status(4, '2026-03-01T10:00:00.000Z', 'CREATED'),
      status(2, '2026-02-28T10:00:00.000Z', 'CREATED'),
    ];
    expect(sortStatusHistory(rows).map((row) => row.id)).toEqual([2, 4, 5]);
    expect(rows.map((row) => row.id)).toEqual([5, 4, 2]);
  });
});

describe('IBAN', () => {
  it('accepts valid accounts however they are typed', () => {
    expect(normalizeIban('nl22 abna-0528 1959 13')).toBe('NL22ABNA0528195913');
    expect(isValidIban('nl22 abna 0528 1959 13')).toBe(true);
    expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
  });

  it.each([
    ['wrong check digits', 'NL00 ABNA 0528195913'],
    ['a digit missing', 'NL22 ABNA 052819591'],
    ['nothing', '   '],
    ['plain text', 'NOT-AN-IBAN'],
    ['far too much', 'A'.repeat(256)],
  ])('refuses %s', (_, value) => {
    expect(isValidIban(value)).toBe(false);
  });

  it('shows an IBAN in groups of four, without a trailing space', () => {
    expect(groupIban('NL22ABNA0528195913')).toBe('NL22 ABNA 0528 1959 13');
    expect(groupIban('BE68539007547034')).toBe('BE68 5390 0754 7034');
  });
});

describe('bank account fields', () => {
  const schema = z.object(payoutBankAccountFields);
  const messages = (input: z.input<typeof schema>) =>
    schema.safeParse(input).error?.issues.map((issue) => [issue.path[0], issue.message]);

  it('trims the name and sends the IBAN in capitals without spaces', () => {
    expect(schema.parse({ bankAccountName: ' B. van den Berg ', bankAccountNumber: ' nl22 abna 0528195913 ' })).toEqual({
      bankAccountName: 'B. van den Berg',
      bankAccountNumber: 'NL22ABNA0528195913',
    });
  });

  it('gives each wrong field one reason', () => {
    expect(messages({ bankAccountName: '  ', bankAccountNumber: ' ' })).toEqual([
      ['bankAccountName', 'accountNameRequired'],
      ['bankAccountNumber', 'ibanRequired'],
    ]);
    expect(messages({ bankAccountName: 'x'.repeat(256), bankAccountNumber: 'NL00ABNA0528195913' })).toEqual([
      ['bankAccountName', 'accountNameTooLong'],
      ['bankAccountNumber', 'ibanInvalid'],
    ]);
  });
});

it.each([
  ['MEMBER', true],
  ['LOCAL_USER', true],
  ['LOCAL_ADMIN', false],
  ['ORGAN', false],
  ['INVOICE', false],
  [undefined, false],
])('lets a %s request a payout: %s', (type, expected) => {
  expect(isEligiblePayoutRequesterType(type)).toBe(expected);
});

it.each([
  [409, 'OPEN_REQUEST_EXISTS', 'openRequestExists'],
  [409, 'DEPOSIT_PENDING', 'depositPending'],
  [409, 'AMOUNT_CHANGED', 'amountChanged'],
  [409, 'INSUFFICIENT_BALANCE', 'insufficientBalance'],
  [409, 'INVALID_STATE_TRANSITION', 'invalidStateTransition'],
  [409, 'USER_DELETED', 'userDeleted'],
  [409, 'PAYOUT_REQUEST_NOT_APPROVED', 'notApproved'],
  [400, 'CLOSE_ACCOUNT_NOT_ALLOWED', 'closeAccountNotAllowed'],
  [400, 'INVALID_USER_TYPE', 'invalidUserType'],
  [400, 'VALIDATION_ERROR', 'validation'],
  [502, 'PDF_SERVICE_FAILED', 'pdfFailed'],
  [409, 'toString', 'generic'],
  [403, undefined, 'forbidden'],
  [404, undefined, 'notFound'],
  [503, undefined, 'maintenance'],
])('maps %i %s to %s', (status, code, key) => {
  expect(payoutErrorKey(new ApiError(status, 'x', { code }))).toBe(key);
});

it('maps anything that is not an API error to the generic message', () => {
  expect(payoutErrorKey(new Error('network'))).toBe('generic');
});
