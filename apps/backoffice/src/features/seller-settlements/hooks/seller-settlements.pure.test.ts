import { ApiError, type SalesDayResponse, type SellerPayoutResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  activeOverlaps,
  amsterdamDayStartIso,
  canPreviewOrganSales,
  canReadOrganBalance,
  canReadOrganUsers,
  daySpanWindowIso,
  formatDateTime,
  formatDayShort,
  formatMonth,
  formatOrganName,
  formatSellerPayoutNumber,
  formatSettlementPeriod,
  groupDaysByMonth,
  hasActiveDirectoryFilters,
  isAmsterdamMidnight,
  isDay,
  isMonth,
  isReversedPayout,
  latestActivePayout,
  monthDaySpan,
  nextCalendarMonth,
  parseNewSettlementSearch,
  parseSellerSettlementsSearch,
  parseSettlementDetailSearch,
  resumeAfterPayout,
  sellerPayoutErrorKey,
  settlementDriftCents,
  shiftDay,
  suggestMonthlyReference,
  toAmsterdamDay,
  toAmsterdamMonth,
  toSellerPayoutsListParams,
  toSellerSettlementsSearchParams,
  unsettledSalesDays,
  validateCreateSettlementForm,
} from './seller-settlements.pure';

function makePayout(overrides: Partial<SellerPayoutResponse> = {}): SellerPayoutResponse {
  return {
    id: 1,
    createdAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-06-01T08:00:00.000Z',
    requestedBy: { id: 10, firstName: 'BAC', lastName: '' },
    amount: { amount: 14550, currency: 'EUR', precision: 2 },
    startDate: '2026-04-30T22:00:00.000Z',
    endDate: '2026-05-31T22:00:00.000Z',
    reference: 'Payout May 2026',
    reversedAt: null,
    ...overrides,
  };
}

function makeDay(date: string, paidCount: number, unpaidCount: number): SalesDayResponse {
  const total = (transactionCount: number) => ({
    transactionCount,
    totalInclVat: { amount: transactionCount * 100, currency: 'EUR', precision: 2 },
  });
  return { date, paid: total(paidCount), unpaid: total(unpaidCount) };
}

describe('seller-settlements.pure', () => {
  it('formats payout numbers and organ names cleanly', () => {
    expect(formatSellerPayoutNumber(1)).toBe('SDS-SP-0001');
    expect(formatSellerPayoutNumber(12345)).toBe('SDS-SP-12345');
    expect(formatOrganName({ id: 10, firstName: 'BAC', lastName: 'Activities' })).toBe('BAC Activities');
    expect(formatOrganName({ id: 10, firstName: 'I.V.V.', lastName: '' })).toBe('I.V.V.');
    expect(formatOrganName({ id: 10 })).toBe('#10');
    expect(formatOrganName({})).toBe('-');
  });

  it('validates days and months and handles Europe/Amsterdam CET/CEST DST boundaries', () => {
    expect(isDay('2026-05-01')).toBe(true);
    expect(isDay('2026-02-29')).toBe(false);
    expect(isDay('bad')).toBe(false);
    expect(isMonth('2026-05')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);

    expect(amsterdamDayStartIso('2026-05-01')).toBe('2026-04-30T22:00:00.000Z');
    expect(amsterdamDayStartIso('2026-12-01')).toBe('2026-11-30T23:00:00.000Z');
    expect(amsterdamDayStartIso('invalid')).toBe('');

    expect(shiftDay('2026-05-31', 1)).toBe('2026-06-01');
    expect(shiftDay('2026-05-01', -1)).toBe('2026-04-30');
    expect(shiftDay('bad', 1)).toBe('bad');

    expect(toAmsterdamDay('2026-04-30T22:30:00.000Z')).toBe('2026-05-01');
    expect(toAmsterdamDay('bad')).toBe('');
    expect(toAmsterdamMonth('2026-04-30T22:30:00.000Z')).toBe('2026-05');
    expect(toAmsterdamMonth('bad')).toBe('');

    expect(nextCalendarMonth('2026-12')).toBe('2027-01');
    expect(nextCalendarMonth('bad')).toBe('bad');

    expect(isAmsterdamMidnight('2026-04-30T22:00:00.000Z')).toBe(true);
    expect(isAmsterdamMidnight('2026-04-30T23:00:00.000Z')).toBe(false);
    expect(isAmsterdamMidnight('bad')).toBe(false);
  });

  it('keeps only days with unsettled sales and groups them by month', () => {
    const days = unsettledSalesDays([
      makeDay('2026-04-30', 0, 2),
      makeDay('2026-05-01', 3, 0),
      makeDay('2026-05-14', 1, 1),
      makeDay('2026-05-21', 0, 4),
    ]);
    expect(
      groupDaysByMonth(days).map((group) => [group.month, group.days.map((day) => day.date)]),
    ).toEqual([
      ['2026-04', ['2026-04-30']],
      ['2026-05', ['2026-05-14', '2026-05-21']],
    ]);
    expect(monthDaySpan('2026-02')).toEqual({ fromDay: '2026-02-01', tillDay: '2026-02-28' });
    expect(monthDaySpan('2026-12')).toEqual({ fromDay: '2026-12-01', tillDay: '2026-12-31' });
  });

  it('starts after a settlement that ended inside the window, unless older days are unsettled', () => {
    const window = {
      startDate: '2026-05-13T22:00:00.000Z',
      endDate: '2026-05-14T22:00:00.000Z',
    };
    const midday = '2026-05-14T13:00:00.000Z';
    expect(resumeAfterPayout(window, midday, '2026-05-14')).toEqual({
      startDate: midday,
      endDate: window.endDate,
    });
    expect(resumeAfterPayout(window, midday, '2026-05-13')).toEqual(window);
    expect(resumeAfterPayout(window, '2026-05-01T22:00:00.000Z', '2026-05-14')).toEqual(window);
    expect(resumeAfterPayout(window, '2026-05-20T22:00:00.000Z', '2026-05-14')).toEqual(window);
  });

  it('builds day-span windows with clamping to now', () => {
    const now = new Date('2026-06-15T10:00:00.000Z');
    expect(daySpanWindowIso('2026-05-14', '2026-05-14', now)).toEqual({
      startDate: '2026-05-13T22:00:00.000Z',
      endDate: '2026-05-14T22:00:00.000Z',
    });
    expect(daySpanWindowIso('2026-06-15', '2026-06-15', now)).toEqual({
      startDate: '2026-06-14T22:00:00.000Z',
      endDate: '2026-06-15T10:00:00.000Z',
    });
    expect(daySpanWindowIso('2026-06-16', '2026-06-16', now)).toBeNull();
    expect(daySpanWindowIso('2026-05-15', '2026-05-14', now)).toBeNull();
  });

  it('formats settlement periods, dates, and monthly reference suggestions', () => {
    expect(
      formatSettlementPeriod('2026-04-30T22:00:00.000Z', '2026-05-31T22:00:00.000Z', 'en-NL'),
    ).toContain('May');
    expect(
      formatSettlementPeriod('2026-05-13T22:00:00.000Z', '2026-05-14T22:00:00.000Z', 'en-NL'),
    ).not.toContain(' - ');
    expect(
      formatSettlementPeriod('2026-05-14T10:00:00.000Z', '2026-05-14T18:00:00.000Z', 'en-NL'),
    ).toContain(' - ');
    expect(formatSettlementPeriod('bad', '2026-05-14T18:00:00.000Z', 'en-NL')).toBe('-');

    expect(formatDateTime('2026-05-14T12:00:00.000Z', 'en-NL')).toContain('2026');
    expect(formatDateTime('bad', 'en-NL')).toBe('-');
    expect(formatDayShort('2026-10-14', 'en-NL')).toContain('14');
    expect(formatDayShort('bad', 'en-NL')).toBe('bad');

    expect(formatMonth('2026-05', 'nl-NL')).toBe('mei 2026');
    expect(formatMonth('bad', 'nl-NL')).toBe('bad');
    expect(suggestMonthlyReference('2026-05', 'en')).toBe('Payout May 2026');
    expect(suggestMonthlyReference('2026-05', 'nl')).toBe('Uitbetaling mei 2026');
    expect(suggestMonthlyReference('bad', 'en')).toBe('');
  });

  it('parses and serializes URL search params and list params', () => {
    const parsed = parseSellerSettlementsSearch({
      tab: 'ready',
      organId: '10',
      q: '  May 2026  ',
      status: 'reversed',
      from: '2026-05-01',
      till: '2026-05-31',
      page: '2',
      pageSize: '50',
    });
    expect(parsed).toEqual({
      tab: 'ready',
      organId: 10,
      q: '  May 2026  ',
      status: 'reversed',
      from: '2026-05-01',
      till: '2026-05-31',
      page: 2,
      pageSize: 50,
    });
    expect(toSellerSettlementsSearchParams(parsed)).toEqual({
      tab: 'ready',
      organId: 10,
      q: '  May 2026  ',
      status: 'reversed',
      from: '2026-05-01',
      till: '2026-05-31',
      page: 2,
      pageSize: 50,
    });

    const defaults = parseSellerSettlementsSearch({
      organId: 0,
      q: 123,
      status: 'bogus',
      from: 'nope',
      till: 'nope',
      page: -1,
      pageSize: 999,
    });
    expect(defaults).toEqual({
      tab: 'all',
      organId: undefined,
      q: '',
      status: 'all',
      from: '',
      till: '',
      page: 1,
      pageSize: 20,
    });
    expect(toSellerSettlementsSearchParams(defaults)).toEqual({
      tab: undefined,
      organId: undefined,
      q: undefined,
      status: undefined,
      from: undefined,
      till: undefined,
      page: undefined,
      pageSize: undefined,
    });

    expect(parseNewSettlementSearch({ organId: 12 })).toEqual({ organId: 12 });
    expect(parseSettlementDetailSearch({ tab: 'sales' })).toEqual({ tab: 'sales' });
    expect(parseSettlementDetailSearch({ tab: 'unknown' })).toEqual({ tab: 'overview' });
    expect(toSellerPayoutsListParams(parsed, 99)).toEqual({
      page: 2,
      pageSize: 50,
      requestedById: 99,
      fromDate: '2026-04-30T22:00:00.000Z',
      tillDate: '2026-05-31T22:00:00.000Z',
      reference: 'May 2026',
      reversed: true,
    });
    expect(toSellerPayoutsListParams({ ...defaults, status: 'active' })).toEqual({
      page: 1,
      pageSize: 20,
      requestedById: undefined,
      fromDate: undefined,
      tillDate: undefined,
      reference: undefined,
      reversed: false,
    });
    expect(toSellerPayoutsListParams(defaults)).toEqual({
      page: 1,
      pageSize: 20,
      requestedById: undefined,
      fromDate: undefined,
      tillDate: undefined,
      reference: undefined,
      reversed: undefined,
    });

    expect(hasActiveDirectoryFilters(defaults, false)).toBe(false);
    expect(hasActiveDirectoryFilters({ ...defaults, q: '   ' }, false)).toBe(false);
    expect(hasActiveDirectoryFilters({ ...defaults, q: 'April' }, true)).toBe(true);
    expect(hasActiveDirectoryFilters({ ...defaults, status: 'reversed' }, true)).toBe(true);
    expect(hasActiveDirectoryFilters({ ...defaults, organId: 10 }, false)).toBe(true);
    expect(hasActiveDirectoryFilters({ ...defaults, organId: 10 }, true)).toBe(false);
    expect(hasActiveDirectoryFilters({ ...defaults, from: '2026-05-01' }, true)).toBe(true);
  });

  it('evaluates reversal, overlaps, drift, secondary permissions, errors, and form validation', () => {
    const rev = makePayout({ id: 2, reversedAt: '2026-06-02T10:00:00.000Z' });
    const act = makePayout({ id: 1, reversedAt: null });
    expect(isReversedPayout(rev)).toBe(true);
    expect(isReversedPayout(act)).toBe(false);
    expect(latestActivePayout([rev, act])?.id).toBe(1);
    expect(activeOverlaps([rev, act]).map((p) => p.id)).toEqual([1]);
    expect(settlementDriftCents(10000, 11250)).toBe(1250);

    const allCan = () => true;
    const organOnlyCan = (_a: string, rel: string | readonly string[]) => rel === 'organ';
    expect(canReadOrganUsers(allCan)).toBe(true);
    expect(canReadOrganUsers(organOnlyCan)).toBe(false);
    expect(canReadOrganBalance(allCan, false)).toBe(true);
    expect(canReadOrganBalance(organOnlyCan, true)).toBe(true);
    expect(canReadOrganBalance(organOnlyCan, false)).toBe(false);
    expect(canPreviewOrganSales(allCan)).toBe(true);
    expect(canPreviewOrganSales(organOnlyCan)).toBe(false);
    expect(
      canPreviewOrganSales((action, rel, res) => action === 'create' && rel === 'all' && res === 'SellerPayout'),
    ).toBe(true);

    expect(sellerPayoutErrorKey(new ApiError(503, 'maint'))).toBe('maintenance');
    expect(sellerPayoutErrorKey(new ApiError(403, 'nope'))).toBe('forbidden');
    expect(
      sellerPayoutErrorKey(new ApiError(409, 'overlap', { code: 'OVERLAPPING_WINDOW' })),
    ).toBe('overlappingWindow');
    expect(
      sellerPayoutErrorKey(new ApiError(400, 'organ only', { code: 'INVALID_USER_TYPE' })),
    ).toBe('invalidUserType');
    expect(
      sellerPayoutErrorKey(new ApiError(400, 'no sales', { code: 'EMPTY_WINDOW' })),
    ).toBe('emptyWindow');
    expect(sellerPayoutErrorKey(new ApiError(404, 'missing'))).toBe('notFound');
    expect(sellerPayoutErrorKey(new Error('x'))).toBe('generic');

    const now = new Date('2026-06-15T10:00:00.000Z');
    expect(
      validateCreateSettlementForm({ reference: '', hasOverlap: false, now }),
    ).toEqual({
      organ: 'organRequired',
      reference: 'referenceRequired',
      period: 'periodRequired',
    });
    expect(
      validateCreateSettlementForm({
        organId: 10,
        reference: 'x'.repeat(241),
        startDate: '2026-05-10T00:00:00.000Z',
        endDate: '2026-05-10T00:00:00.000Z',
        previewTotalCents: 0,
        hasOverlap: false,
        now,
      }),
    ).toEqual({
      reference: 'referenceTooLong',
      period: 'periodInvalid',
      amount: 'emptyWindow',
    });
    expect(
      validateCreateSettlementForm({
        organId: 10,
        reference: 'Future',
        startDate: '2026-06-10T00:00:00.000Z',
        endDate: '2026-06-20T00:00:00.000Z',
        hasOverlap: false,
        now,
      }),
    ).toEqual({ period: 'periodFuture' });
    expect(
      validateCreateSettlementForm({
        organId: 10,
        reference: 'Overlap',
        startDate: '2026-05-01T00:00:00.000Z',
        endDate: '2026-06-01T00:00:00.000Z',
        hasOverlap: true,
        now,
      }),
    ).toEqual({ period: 'periodOverlap' });
    expect(
      validateCreateSettlementForm({
        organId: 10,
        reference: 'Payout May 2026',
        startDate: '2026-04-30T22:00:00.000Z',
        endDate: '2026-05-31T22:00:00.000Z',
        previewTotalCents: 14550,
        hasOverlap: false,
        now,
      }),
    ).toEqual({});
  });
});
