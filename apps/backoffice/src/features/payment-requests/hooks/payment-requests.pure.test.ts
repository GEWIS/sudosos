import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  actionProblem,
  createFormSchema,
  debtPrefillCents,
  defaultExpiry,
  effectiveStatus,
  isEligibleBeneficiary,
  parseEuroCents,
  parsePaymentRequestsSearch,
  reasonLimit,
  settlement,
  shareLink,
  toListParams,
  toSearchParams,
} from './payment-requests.pure';

describe('parseEuroCents', () => {
  it.each([
    ['184.20', 18420],
    ['184,2', 18420],
    [' 5 ', 500],
    ['0.01', 1],
  ])('reads %s as %i cents', (raw, cents) => {
    expect(parseEuroCents(raw)).toBe(cents);
  });

  it.each(['', '0', '0.00', '-5', '1.234', '1e3', 'abc', '1.000,00', '99999999999'])(
    'rejects %s',
    (raw) => {
      expect(parseEuroCents(raw)).toBeNull();
    },
  );
});

describe('debtPrefillCents', () => {
  it('offers exactly the debt and nothing for a zero or positive balance', () => {
    expect(debtPrefillCents(-4275)).toBe(4275);
    expect(debtPrefillCents(0)).toBeNull();
    expect(debtPrefillCents(300)).toBeNull();
    expect(debtPrefillCents(undefined)).toBeNull();
  });
});

describe('reasonLimit', () => {
  it.each([1, 42, 123456])('fills the transfer description exactly for actor %i', (actorId) => {
    const prefix = `PaymentRequest 123e4567-e89b-12d3-a456-426614174000 fulfilled externally by ${actorId}: `;
    expect(prefix.length + reasonLimit(actorId)).toBe(255);
  });
});

describe('shareLink', () => {
  it('points at the public pay page on the same origin', () => {
    expect(shareLink('https://sudosos.test', 'abc')).toBe('https://sudosos.test/pay/abc');
  });
});

describe('effectiveStatus', () => {
  const expiresAt = '2026-03-01T12:00:00.000Z';

  it('shows a pending request as expired once its expiry passes', () => {
    expect(effectiveStatus({ status: 'PENDING', expiresAt }, new Date('2026-03-01T11:59:59Z'))).toBe(
      'PENDING',
    );
    expect(effectiveStatus({ status: 'PENDING', expiresAt }, new Date('2026-03-01T12:00:00Z'))).toBe(
      'EXPIRED',
    );
  });

  it('never overrides a settled or cancelled status', () => {
    const later = new Date('2027-01-01T00:00:00Z');
    expect(effectiveStatus({ status: 'PAID', expiresAt }, later)).toBe('PAID');
    expect(effectiveStatus({ status: 'CANCELLED', expiresAt }, later)).toBe('CANCELLED');
  });
});

describe('settlement', () => {
  const fulfilledBy = { id: 2, firstName: 'Ada', lastName: 'Admin' };

  it('tells an online payment from a request marked paid', () => {
    expect(settlement({ paidAt: '2026-03-01T12:00:00Z' })).toBe('online');
    expect(settlement({ paidAt: '2026-03-01T12:00:00Z', fulfilledBy })).toBe('marked');
    expect(settlement({ paidAt: null })).toBeNull();
  });
});

describe('isEligibleBeneficiary', () => {
  it('allows members, local accounts and invoice accounts only', () => {
    for (const type of ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE']) {
      expect(isEligibleBeneficiary(type)).toBe(true);
    }
    for (const type of ['ORGAN', 'INTEGRATION', 'POINT_OF_SALE', undefined]) {
      expect(isEligibleBeneficiary(type)).toBe(false);
    }
  });
});

describe('defaultExpiry', () => {
  it('is 23:59 local time the given number of days ahead', () => {
    expect(defaultExpiry(new Date(2026, 11, 23, 9, 0), 14)).toBe('2027-01-06T23:59');
  });
});

describe('createFormSchema', () => {
  const valid = {
    forId: 7,
    amount: '184.20',
    expiresAt: defaultExpiry(new Date(), 14),
    description: '',
  };

  function errorOf(patch: Partial<typeof valid>, field: string) {
    const result = createFormSchema.safeParse({ ...valid, ...patch });
    return result.error?.issues.find((issue) => issue.path[0] === field)?.message;
  }

  it('accepts a complete request', () => {
    expect(createFormSchema.safeParse(valid).success).toBe(true);
  });

  it('mirrors the server rules', () => {
    expect(errorOf({ forId: 0 }, 'forId')).toBe('beneficiaryRequired');
    expect(errorOf({ amount: '0' }, 'amount')).toBe('amountInvalid');
    expect(errorOf({ expiresAt: '' }, 'expiresAt')).toBe('expiryRequired');
    expect(errorOf({ expiresAt: '2020-01-01T10:00' }, 'expiresAt')).toBe('expiryPast');
    expect(errorOf({ description: 'x'.repeat(256) }, 'description')).toBe('descriptionTooLong');
    expect(errorOf({ description: ` ${'x'.repeat(255)} ` }, 'description')).toBeUndefined();
  });
});

describe('search params', () => {
  it('round-trips every filter', () => {
    const raw = {
      status: 'PENDING',
      forId: '7',
      createdById: '2',
      from: '2026-03-01',
      till: '2026-03-12',
      page: '2',
      pageSize: '5',
    };
    expect(toSearchParams(parsePaymentRequestsSearch(raw))).toEqual(raw);
  });

  it('drops values it does not understand', () => {
    expect(
      toSearchParams(
        parsePaymentRequestsSearch({
          status: 'NOPE',
          forId: '-1',
          from: '2026-02-30',
          page: 'x',
          pageSize: '7',
        }),
      ),
    ).toEqual({});
  });

  it('sends the chosen status as a list of one', () => {
    expect(toListParams(parsePaymentRequestsSearch({ status: 'PAID' })).status).toEqual(['PAID']);
    expect(toListParams(parsePaymentRequestsSearch({})).status).toBeUndefined();
  });

  it('includes the last day by sending the start of the day after it', () => {
    const params = toListParams(
      parsePaymentRequestsSearch({ from: '2026-03-01', till: '2026-03-12', page: '3', pageSize: '5' }),
    );
    expect(params.fromDate).toBe(new Date(2026, 2, 1).toISOString());
    expect(params.tillDate).toBe(new Date(2026, 2, 13).toISOString());
    expect(params.take).toBe(5);
    expect(params.skip).toBe(10);
  });
});

describe('actionProblem', () => {
  it('reports maintenance before an unknown outcome', () => {
    expect(actionProblem(new ApiError(503, 'x', {}))).toEqual({ kind: 'maintenance' });
  });

  it('treats a lost response or a server error as an unknown outcome', () => {
    expect(actionProblem(new ApiError(0, 'x'))).toEqual({ kind: 'unknown-outcome' });
    expect(actionProblem(new ApiError(500, 'x', {}))).toEqual({ kind: 'unknown-outcome' });
    expect(actionProblem(new TypeError('x'))).toEqual({ kind: 'unknown-outcome' });
  });

  it('keeps the server message for a refused request', () => {
    const error = new ApiError(404, 'Beneficiary not found.', { code: 'BENEFICIARY_NOT_FOUND' });
    expect(actionProblem(error)).toEqual({ kind: 'message', message: 'Beneficiary not found.' });
  });

  it('uses its own copy for the state conflicts and never says links are disabled', () => {
    expect(actionProblem(new ApiError(409, 'x', { code: 'INVALID_STATE_TRANSITION' }))).toEqual({
      kind: 'translated',
      key: 'notPending',
    });
    expect(actionProblem(new ApiError(409, 'x', { code: 'PAYMENT_IN_PROGRESS' }))).toEqual({
      kind: 'translated',
      key: 'paymentInProgress',
    });
    expect(actionProblem(new ApiError(409, 'x', { code: 'USER_INACTIVE' }))).toEqual({
      kind: 'translated',
      key: 'userInactive',
    });
    expect(actionProblem(new ApiError(403, 'x', {}))).toEqual({
      kind: 'translated',
      key: 'forbidden',
    });
    expect(actionProblem(new ApiError(404, '<html>'))).toEqual({
      kind: 'translated',
      key: 'generic',
    });
  });
});
