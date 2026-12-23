import { ApiError, type CanCheck, type PayoutRequestStatusResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  canLookUpPayoutUsers,
  createPayoutFormSchema,
  dayStartIso,
  detailSecondaryAccess,
  formatCentsForInput,
  formatDate,
  formatDateTime,
  formatPayoutReference,
  formatUserName,
  getPayoutActionEligibility,
  hasActivePayoutFilters,
  isDay,
  isEligiblePayoutRequesterType,
  isValidIban,
  normalizeIban,
  parseEuroCents,
  parseMemberPayoutsSearch,
  parsePayoutId,
  payoutErrorKey,
  sortStatusHistory,
  tillDayToExclusiveIso,
  togglePayoutStatus,
  toMemberPayoutsSearchParams,
  toPayoutRequestsListParams,
} from './member-payouts.pure';

describe('member payouts formatting and dates', () => {
  it('formats zero-padded payout references', () => {
    expect(formatPayoutReference(1)).toBe('SDS-PR-0001');
    expect(formatPayoutReference(42)).toBe('SDS-PR-0042');
    expect(formatPayoutReference(12345)).toBe('SDS-PR-12345');
  });

  it('formats user names with fallback to nickname and id', () => {
    expect(formatUserName({ id: 1, firstName: 'Bram', lastName: 'Berg' })).toBe('Bram Berg');
    expect(formatUserName({ id: 2, firstName: '', lastName: '', nickname: 'Brammie' })).toBe(
      'Brammie',
    );
    expect(formatUserName({ id: 3, firstName: '', lastName: '' })).toBe('#3');
    expect(formatUserName(undefined)).toBe('');
  });

  it('parses payout ids strictly as positive integers', () => {
    expect(parsePayoutId('42')).toBe(42);
    expect(parsePayoutId('0')).toBeNull();
    expect(parsePayoutId('-1')).toBeNull();
    expect(parsePayoutId('abc')).toBeNull();
    expect(parsePayoutId('1.5')).toBeNull();
  });

  it('validates days and converts inclusive Amsterdam date ranges to exclusive tillDate', () => {
    expect(isDay('2026-03-12')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('1899-12-31')).toBe(false);
    expect(isDay(123)).toBe(false);

    expect(addDays('2026-03-12', 1)).toBe('2026-03-13');
    expect(dayStartIso('2026-03-01')).toBe('2026-02-28T23:00:00.000Z');
    expect(tillDayToExclusiveIso('2026-03-12')).toBe('2026-03-12T23:00:00.000Z');
    expect(formatDate('2026-03-12T12:00:00.000Z', 'en')).toContain('2026');
    expect(formatDateTime('2026-03-12T12:00:00.000Z', 'en')).toContain('2026');
  });
});

describe('member payouts search params', () => {
  it('parses multi-status, user filters, dates, and pagination from URL search params', () => {
    const parsed = parseMemberPayoutsSearch({
      status: ['CREATED', 'APPROVED', 'CREATED', 'INVALID'],
      requestedById: '7',
      approvedById: '3',
      from: '2026-03-01',
      till: '2026-03-12',
      page: '2',
      pageSize: '10',
    });

    expect(parsed).toEqual({
      status: ['CREATED', 'APPROVED'],
      requestedById: 7,
      approvedById: 3,
      from: '2026-03-01',
      till: '2026-03-12',
      page: 2,
      pageSize: 10,
    });
    expect(hasActivePayoutFilters(parsed)).toBe(true);

    expect(toMemberPayoutsSearchParams(parsed)).toEqual({
      status: ['CREATED', 'APPROVED'],
      requestedById: '7',
      approvedById: '3',
      from: '2026-03-01',
      till: '2026-03-12',
      page: '2',
      pageSize: '10',
    });

    expect(toPayoutRequestsListParams(parsed)).toEqual({
      page: 2,
      pageSize: 10,
      status: ['CREATED', 'APPROVED'],
      requestedById: 7,
      approvedById: 3,
      fromDate: '2026-02-28T23:00:00.000Z',
      tillDate: '2026-03-12T23:00:00.000Z',
    });
  });

  it('normalizes single status string, invalid values, and defaults', () => {
    const single = parseMemberPayoutsSearch({ status: 'DENIED', page: '0', pageSize: '999' });
    expect(single.status).toEqual(['DENIED']);
    expect(single.page).toBe(1);
    expect(single.pageSize).toBe(20);

    const empty = parseMemberPayoutsSearch({});
    expect(hasActivePayoutFilters(empty)).toBe(false);
    expect(toMemberPayoutsSearchParams(empty)).toEqual({
      status: undefined,
      requestedById: undefined,
      approvedById: undefined,
      from: undefined,
      till: undefined,
      page: undefined,
      pageSize: undefined,
    });
  });

  it('toggles status chips in canonical order', () => {
    expect(togglePayoutStatus([], 'APPROVED')).toEqual(['APPROVED']);
    expect(togglePayoutStatus(['APPROVED'], 'CREATED')).toEqual(['CREATED', 'APPROVED']);
    expect(togglePayoutStatus(['CREATED', 'APPROVED'], 'CREATED')).toEqual(['APPROVED']);
  });
});

describe('status history sorting', () => {
  it('sorts chronologically by createdAt then id', () => {
    const rows: PayoutRequestStatusResponse[] = [
      {
        id: 5,
        createdAt: '2026-03-01T10:00:00.000Z',
        updatedAt: '2026-03-01T10:00:00.000Z',
        state: 'APPROVED',
      },
      {
        id: 4,
        createdAt: '2026-03-01T10:00:00.000Z',
        updatedAt: '2026-03-01T10:00:00.000Z',
        state: 'CREATED',
      },
      {
        id: 2,
        createdAt: '2026-02-28T10:00:00.000Z',
        updatedAt: '2026-02-28T10:00:00.000Z',
        state: 'CREATED',
      },
    ];
    expect(sortStatusHistory(rows).map((r) => r.id)).toEqual([2, 4, 5]);
  });
});

describe('IBAN, euro parsing, and form validation', () => {
  it('normalizes and validates IBAN structure and mod-97 checksum', () => {
    expect(normalizeIban('nl22 abna-0528 1959 13')).toBe('NL22ABNA0528195913');
    expect(isValidIban('NL22 ABNA 0528195913')).toBe(true);
    expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(isValidIban('NL00 ABNA 0528195913')).toBe(false);
    expect(isValidIban('NL22 ABNA 052819591')).toBe(false);
    expect(isValidIban('')).toBe(false);
    expect(isValidIban('   ')).toBe(false);
    expect(isValidIban('NOT-AN-IBAN')).toBe(false);
    expect(isValidIban('A'.repeat(256))).toBe(false);
  });

  it('parses positive euro amounts with up to two decimals', () => {
    expect(parseEuroCents('27.40')).toBe(2740);
    expect(parseEuroCents('27,40')).toBe(2740);
    expect(parseEuroCents('27')).toBe(2700);
    expect(parseEuroCents('0.5')).toBe(50);
    expect(parseEuroCents('0')).toBeNull();
    expect(parseEuroCents('0.00')).toBeNull();
    expect(parseEuroCents('-5')).toBeNull();
    expect(parseEuroCents('12.345')).toBeNull();
    expect(parseEuroCents('abc')).toBeNull();
    expect(parseEuroCents('')).toBeNull();
    expect(formatCentsForInput(2740)).toBe('27.40');
  });

  it('validates create payout form schema', () => {
    const valid = createPayoutFormSchema.safeParse({
      forId: 7,
      amount: '27.40',
      bankAccountName: ' B. van den Berg ',
      bankAccountNumber: ' NL22 ABNA 0528195913 ',
    });
    expect(valid.success).toBe(true);

    const invalid = createPayoutFormSchema.safeParse({
      forId: 0,
      amount: '0',
      bankAccountName: '   ',
      bankAccountNumber: 'NL00 ABNA 0528195913',
    });
    expect(invalid.success).toBe(false);
  });

  it('restricts eligible requester user types to MEMBER and LOCAL_USER', () => {
    expect(isEligiblePayoutRequesterType('MEMBER')).toBe(true);
    expect(isEligiblePayoutRequesterType('LOCAL_USER')).toBe(true);
    expect(isEligiblePayoutRequesterType('ORGAN')).toBe(false);
    expect(isEligiblePayoutRequesterType('INVOICE')).toBe(false);
    expect(isEligiblePayoutRequesterType('LOCAL_ADMIN')).toBe(false);
    expect(isEligiblePayoutRequesterType('INTEGRATION')).toBe(false);
    expect(isEligiblePayoutRequesterType('POINT_OF_SALE')).toBe(false);
  });
});

describe('permissions, action eligibility, and error mapping', () => {
  it('checks 3-attribute User lookup and own/all secondary detail reads', () => {
    const restrictedAll: CanCheck = (action, relation, resource, attr) =>
      action === 'get' &&
      relation === 'all' &&
      resource === 'User' &&
      ['id', 'firstName', 'lastName'].includes(attr ?? '');
    expect(canLookUpPayoutUsers(restrictedAll)).toBe(true);

    const ownOnly: CanCheck = (action, relation, resource) =>
      action === 'get' &&
      (Array.isArray(relation) ? relation.includes('own') : relation === 'own') &&
      (resource === 'User' || resource === 'Balance');
    expect(detailSecondaryAccess(ownOnly, 7, 7)).toEqual({
      canReadUser: true,
      canReadBalance: true,
    });
    expect(detailSecondaryAccess(ownOnly, 7, 8)).toEqual({
      canReadUser: false,
      canReadBalance: false,
    });
  });

  it('computes Approve, Deny, Cancel, and PDF eligibility across states and constraints', () => {
    expect(
      getPayoutActionEligibility({
        status: 'CREATED',
        canUpdateAll: true,
        canUpdateOwn: false,
        isOwnRequest: false,
        requesterDeleted: false,
        liveBalanceCents: 3000,
        amountCents: 2000,
      }),
    ).toEqual({
      canApprove: true,
      approveDisabled: false,
      canDeny: true,
      canCancel: false,
      canDownloadPdf: false,
      insufficientBalance: false,
      requesterDeleted: false,
    });

    expect(
      getPayoutActionEligibility({
        status: 'CREATED',
        canUpdateAll: true,
        canUpdateOwn: false,
        isOwnRequest: false,
        requesterDeleted: false,
        liveBalanceCents: 1000,
        amountCents: 1500,
      }),
    ).toMatchObject({
      canApprove: true,
      approveDisabled: true,
      canDeny: true,
      insufficientBalance: true,
    });

    expect(
      getPayoutActionEligibility({
        status: 'CREATED',
        canUpdateAll: true,
        canUpdateOwn: false,
        isOwnRequest: false,
        requesterDeleted: true,
        liveBalanceCents: 5000,
        amountCents: 1000,
      }),
    ).toMatchObject({
      canApprove: false,
      approveDisabled: true,
      canDeny: true,
      requesterDeleted: true,
    });

    expect(
      getPayoutActionEligibility({
        status: 'CREATED',
        canUpdateAll: true,
        canUpdateOwn: false,
        isOwnRequest: true,
        amountCents: 1000,
      }),
    ).toMatchObject({
      canApprove: true,
      approveDisabled: false,
      canCancel: true,
    });

    expect(
      getPayoutActionEligibility({
        status: 'APPROVED',
        canUpdateAll: true,
        canUpdateOwn: true,
        isOwnRequest: true,
        amountCents: 1000,
      }),
    ).toEqual({
      canApprove: false,
      approveDisabled: true,
      canDeny: false,
      canCancel: false,
      canDownloadPdf: true,
      insufficientBalance: false,
      requesterDeleted: false,
    });
  });

  it('maps every PayoutRequestErrorResponse code and HTTP fallback', () => {
    expect(payoutErrorKey(new ApiError(409, 'x', { code: 'INSUFFICIENT_BALANCE' }))).toBe(
      'insufficientBalance',
    );
    expect(payoutErrorKey(new ApiError(409, 'x', { code: 'INVALID_STATE_TRANSITION' }))).toBe(
      'invalidStateTransition',
    );
    expect(payoutErrorKey(new ApiError(409, 'x', { code: 'USER_DELETED' }))).toBe('userDeleted');
    expect(payoutErrorKey(new ApiError(409, 'x', { code: 'PAYOUT_REQUEST_NOT_APPROVED' }))).toBe(
      'notApproved',
    );
    expect(payoutErrorKey(new ApiError(400, 'x', { code: 'INVALID_USER_TYPE' }))).toBe(
      'invalidUserType',
    );
    expect(payoutErrorKey(new ApiError(400, 'x', { code: 'VALIDATION_ERROR' }))).toBe('validation');
    expect(payoutErrorKey(new ApiError(403, 'x'))).toBe('forbidden');
    expect(payoutErrorKey(new ApiError(404, 'x'))).toBe('notFound');
    expect(payoutErrorKey(new ApiError(503, 'x'))).toBe('maintenance');
    expect(payoutErrorKey(new Error('network'))).toBe('generic');
  });
});
