import type { CanCheck } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  canLookUpPayoutUsers,
  canReadRequester,
  createPayoutFormSchema,
  dayStartIso,
  formatDate,
  formatDateTime,
  formatUserName,
  getPayoutActionEligibility,
  hasActivePayoutFilters,
  isDay,
  parseMemberPayoutsSearch,
  parsePayoutId,
  tillDayToExclusiveIso,
  togglePayoutStatus,
  toMemberPayoutsSearchParams,
  toPayoutRequestsListParams,
} from './member-payouts.pure';

describe('member payouts formatting and dates', () => {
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

it('trims the bank details of a new request and needs a requester', () => {
  expect(
    createPayoutFormSchema.parse({
      forId: 7,
      bankAccountName: ' B. van den Berg ',
      bankAccountNumber: 'nl22 abna 0528 1959 13',
    }),
  ).toEqual({
    forId: 7,
    bankAccountName: 'B. van den Berg',
    bankAccountNumber: 'NL22ABNA0528195913',
  });
  const invalid = createPayoutFormSchema.safeParse({
    forId: 0,
    bankAccountName: 'B. van den Berg',
    bankAccountNumber: 'NL22ABNA0528195913',
  });
  expect(invalid.error?.issues.map((issue) => issue.message)).toEqual(['requesterRequired']);
});

describe('permissions and action eligibility', () => {
  it('checks the user lookup attributes and reads the requester with an own or all grant', () => {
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
    expect(canReadRequester(ownOnly, 7, 7)).toBe(true);
    expect(canReadRequester(ownOnly, 7, 8)).toBe(false);
  });

  const pending = {
    status: 'CREATED',
    canUpdateAll: true,
    canUpdateOwn: false,
    isOwnRequest: false,
    amountCents: 2000,
  } as const;

  it('lets a treasurer approve or deny a pending request, but not cancel it for someone else', () => {
    expect(getPayoutActionEligibility(pending)).toEqual({
      canApprove: true,
      canDeny: true,
      canCancel: false,
      canDownloadPdf: false,
      nothingToPayOut: false,
    });
    expect(getPayoutActionEligibility({ ...pending, isOwnRequest: true }).canCancel).toBe(true);
  });

  it.each([0, -833])('only allows denying a pending request at %i cents', (amountCents) => {
    expect(getPayoutActionEligibility({ ...pending, amountCents })).toMatchObject({
      canApprove: false,
      canDeny: true,
      nothingToPayOut: true,
    });
  });

  it('only allows denying a pending request of a deleted account', () => {
    expect(getPayoutActionEligibility({ ...pending, requesterDeleted: true })).toMatchObject({
      canApprove: false,
      canDeny: true,
      nothingToPayOut: false,
    });
  });

  it('only offers the PDF once a request is approved', () => {
    expect(
      getPayoutActionEligibility({ ...pending, status: 'APPROVED', isOwnRequest: true }),
    ).toEqual({
      canApprove: false,
      canDeny: false,
      canCancel: false,
      canDownloadPdf: true,
      nothingToPayOut: false,
    });
    expect(
      getPayoutActionEligibility({ ...pending, status: 'DENIED', amountCents: 0 }).nothingToPayOut,
    ).toBe(false);
  });
});
