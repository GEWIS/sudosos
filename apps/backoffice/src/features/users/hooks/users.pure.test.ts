import {
  ApiError,
  type BalanceResponse,
  type SessionOrgan,
  type UserResponse,
} from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  buildUpdateUserDiff,
  computeFineSummary,
  CREATE_ACCOUNT_TYPES,
  createAccountSchema,
  formatCentsForInput,
  formatUserFullName,
  formatUserIdentifier,
  hasActiveDirectoryFilters,
  isDirectoryType,
  isExpiryDateWithinLimit,
  isLocalUserType,
  isStrongPassword,
  isValidEmailFormat,
  isValidPin,
  LOCAL_USER_TYPES,
  localPasswordFormSchema,
  maxExpiryDateValue,
  monthToDateBounds,
  nfcFormSchema,
  parseEurosToCents,
  parseUserDetailSearch,
  parseUsersSearch,
  pinFormSchema,
  reopenActivation,
  reopenProblem,
  resolveUserRelation,
  saveProblem,
  toDateInputValue,
  toUserDetailSearchParams,
  toUsersListParams,
  toUsersSearchParams,
  USER_DIRECTORY_TYPES,
  userToFormValues,
  willWaiverAutoClear,
} from './users.pure';

const baseUser: UserResponse = {
  id: 42,
  firstName: 'Ada',
  lastName: 'Lovelace',
  nickname: 'Countess',
  email: 'ada@sudosos.nl',
  type: 'LOCAL_USER',
  active: true,
  deleted: false,
  ofAge: true,
  canGoIntoDebt: false,
  extensiveDataProcessing: true,
  expiryDate: '2027-06-15T00:00:00.000Z',
  productSelfService: false,
};

function makeBalance(overrides?: Partial<BalanceResponse>): BalanceResponse {
  return {
    id: 42,
    firstName: 'Ada',
    lastName: 'Lovelace',
    type: 'MEMBER',
    active: true,
    deleted: false,
    date: '2026-10-15T00:00:00.000Z',
    amount: { amount: -1000, currency: 'EUR', precision: 2 },
    fine: { amount: 500, currency: 'EUR', precision: 2 },
    fineWaived: { amount: 0, currency: 'EUR', precision: 2 },
    nrFines: 2,
    fineSince: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('type guards and constants', () => {
  it('exposes directory, create, and local user type sets without POINT_OF_SALE', () => {
    expect(USER_DIRECTORY_TYPES).not.toContain('POINT_OF_SALE');
    expect(CREATE_ACCOUNT_TYPES).toEqual(['LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE']);
    expect(LOCAL_USER_TYPES.has('LOCAL_USER')).toBe(true);
    expect(LOCAL_USER_TYPES.has('LOCAL_ADMIN')).toBe(true);
    expect(LOCAL_USER_TYPES.has('MEMBER')).toBe(false);
  });

  it('checks local and directory user types', () => {
    expect(isLocalUserType('LOCAL_USER')).toBe(true);
    expect(isLocalUserType('LOCAL_ADMIN')).toBe(true);
    expect(isLocalUserType('MEMBER')).toBe(false);
    expect(isLocalUserType(undefined)).toBe(false);

    expect(isDirectoryType('MEMBER')).toBe(true);
    expect(isDirectoryType('VOUCHER')).toBe(true);
    expect(isDirectoryType('POINT_OF_SALE')).toBe(false);
    expect(isDirectoryType('')).toBe(false);
    expect(isDirectoryType(123)).toBe(false);
  });
});

describe('formatters and relation resolution', () => {
  it('formats full user names with optional nickname and last name', () => {
    expect(formatUserFullName({ firstName: 'Ada', lastName: 'Lovelace', nickname: 'Countess' })).toBe(
      'Ada "Countess" Lovelace',
    );
    expect(formatUserFullName({ firstName: 'BAC', lastName: '' })).toBe('BAC');
    expect(formatUserFullName({ firstName: 'Bram', lastName: '', nickname: 'B' })).toBe('Bram "B"');
    expect(formatUserFullName({ firstName: 'Mila', lastName: 'Visser' })).toBe('Mila Visser');
  });

  it('formats GEWIS IDs as m-numbers and leaves accounts without memberId empty', () => {
    expect(formatUserIdentifier({ id: 7, type: 'MEMBER', memberId: 7702 })).toBe('m7702');
    expect(formatUserIdentifier({ id: 7, type: 'MEMBER', memberId: undefined })).toBe('');
    expect(formatUserIdentifier({ id: 7, type: 'LOCAL_USER', memberId: 7702 })).toBe('m7702');
    expect(formatUserIdentifier({ id: 7, type: 'LOCAL_USER' })).toBe('');
    expect(formatUserIdentifier({ id: 10, type: 'ORGAN' })).toBe('');
  });

  it('resolves organ, own, and all relations in precedence order', () => {
    const organs: SessionOrgan[] = [
      { id: 10, firstName: 'BAC', active: true, deleted: false, type: 'ORGAN' },
    ];
    expect(resolveUserRelation(10, 1, organs)).toBe('organ');
    expect(resolveUserRelation(10, 10, organs)).toBe('organ');
    expect(resolveUserRelation(1, 1, organs)).toBe('own');
    expect(resolveUserRelation(2, 1, organs)).toBe('all');
    expect(resolveUserRelation(2, undefined, [])).toBe('all');
  });
});

describe('directory search parsing and serialization', () => {
  it('parses directory search params with safe defaults', () => {
    expect(parseUsersSearch({})).toEqual({
      q: '',
      type: '',
      status: 'all',
      ofAge: 'all',
      deleted: false,
      page: 1,
      pageSize: 20,
    });

    expect(
      parseUsersSearch({
        q: 'ada',
        type: 'LOCAL_USER',
        status: 'inactive',
        ofAge: 'false',
        deleted: 'true',
        page: '3',
        pageSize: '50',
      }),
    ).toEqual({
      q: 'ada',
      type: 'LOCAL_USER',
      status: 'inactive',
      ofAge: 'false',
      deleted: true,
      page: 3,
      pageSize: 50,
    });

    expect(
      parseUsersSearch({
        q: 99,
        type: 'POINT_OF_SALE',
        status: 'unknown',
        ofAge: 'yes',
        deleted: true,
        page: 2,
        pageSize: 999,
      }),
    ).toEqual({
      q: '',
      type: '',
      status: 'all',
      ofAge: 'all',
      deleted: true,
      page: 2,
      pageSize: 20,
    });

    expect(parseUsersSearch({ page: '0' }).page).toBe(1);
    expect(parseUsersSearch({ page: -4 }).page).toBe(1);
    expect(parseUsersSearch({ page: 1.5 }).page).toBe(1);
    expect(parseUsersSearch({ page: 'abc' }).page).toBe(1);
    expect(parseUsersSearch({ pageSize: 100 }).pageSize).toBe(100);
  });

  it('serializes directory search params omitting defaults', () => {
    expect(toUsersSearchParams(parseUsersSearch({}))).toEqual({
      q: undefined,
      type: undefined,
      status: undefined,
      ofAge: undefined,
      deleted: undefined,
      page: undefined,
      pageSize: undefined,
    });

    expect(
      toUsersSearchParams({
        q: '   ',
        type: 'MEMBER',
        status: 'active',
        ofAge: 'true',
        deleted: true,
        page: 4,
        pageSize: 50,
      }),
    ).toEqual({
      q: undefined,
      type: 'MEMBER',
      status: 'active',
      ofAge: 'true',
      deleted: 'true',
      page: '4',
      pageSize: '50',
    });

    expect(
      toUsersSearchParams({
        q: 'ada',
        type: '',
        status: 'all',
        ofAge: 'all',
        deleted: false,
        page: 1,
        pageSize: 20,
      }).q,
    ).toBe('ada');
  });

  it('detects active filters and maps to API list params', () => {
    const clean = parseUsersSearch({});
    expect(hasActiveDirectoryFilters(clean)).toBe(false);
    expect(hasActiveDirectoryFilters({ ...clean, q: '   ' })).toBe(false);
    expect(hasActiveDirectoryFilters({ ...clean, q: 'a' })).toBe(true);
    expect(hasActiveDirectoryFilters({ ...clean, type: 'ORGAN' })).toBe(true);
    expect(hasActiveDirectoryFilters({ ...clean, status: 'active' })).toBe(true);
    expect(hasActiveDirectoryFilters({ ...clean, ofAge: 'true' })).toBe(true);
    expect(hasActiveDirectoryFilters({ ...clean, deleted: true })).toBe(true);

    expect(toUsersListParams(clean)).toEqual({
      page: 1,
      pageSize: 20,
      search: undefined,
      type: undefined,
      active: undefined,
      ofAge: undefined,
      deleted: false,
    });

    expect(
      toUsersListParams({
        q: '  ada  ',
        type: 'LOCAL_USER',
        status: 'inactive',
        ofAge: 'true',
        deleted: true,
        page: 2,
        pageSize: 100,
      }),
    ).toEqual({
      page: 2,
      pageSize: 100,
      search: 'ada',
      type: 'LOCAL_USER',
      active: false,
      ofAge: true,
      deleted: true,
    });

    expect(toUsersListParams({ ...clean, status: 'active', ofAge: 'false' })).toMatchObject({
      active: true,
      ofAge: false,
    });
  });
});

describe('detail search and date helpers', () => {
  it('parses and serializes user detail search params', () => {
    expect(parseUserDetailSearch({})).toEqual({
      tab: 'overview',
      month: '',
      lpage: 1,
      mpage: 1,
    });

    const parsed = parseUserDetailSearch({
      tab: 'ledger',
      month: '2026-11',
      lpage: '2',
      mpage: 3,
    });
    expect(parsed).toEqual({ tab: 'ledger', month: '2026-11', lpage: 2, mpage: 3 });
    expect(toUserDetailSearchParams(parsed)).toEqual({
      tab: 'ledger',
      month: '2026-11',
      lpage: '2',
      mpage: '3',
    });

    expect(parseUserDetailSearch({ tab: 'members' }).tab).toBe('members');
    expect(parseUserDetailSearch({ tab: 'access' }).tab).toBe('access');
    expect(parseUserDetailSearch({ tab: 'invoicing' }).tab).toBe('invoicing');
    expect(parseUserDetailSearch({ tab: 'invalid', month: '2026-1' })).toEqual({
      tab: 'overview',
      month: '',
      lpage: 1,
      mpage: 1,
    });
    expect(toUserDetailSearchParams(parseUserDetailSearch({}))).toEqual({
      tab: undefined,
      month: undefined,
      lpage: undefined,
      mpage: undefined,
    });
  });

  it('converts month strings to ISO bounds and rejects invalid months', () => {
    const nov = monthToDateBounds('2026-11');
    expect(nov.fromDate).toBe(new Date(2026, 10, 1, 0, 0, 0, 0).toISOString());
    expect(nov.tillDate).toBe(new Date(2026, 11, 1, 0, 0, 0, 0).toISOString());

    const dec = monthToDateBounds('2026-12');
    expect(dec.fromDate).toBe(new Date(2026, 11, 1, 0, 0, 0, 0).toISOString());
    expect(dec.tillDate).toBe(new Date(2027, 0, 1, 0, 0, 0, 0).toISOString());

    expect(monthToDateBounds('')).toEqual({});
    expect(monthToDateBounds('2026-00')).toEqual({});
    expect(monthToDateBounds('2026-13')).toEqual({});
  });

  it('formats date inputs and validates 18-month expiry limits', () => {
    expect(toDateInputValue(null)).toBe('');
    expect(toDateInputValue(undefined)).toBe('');
    expect(toDateInputValue('not-a-date')).toBe('');
    const formatted = toDateInputValue('2027-06-15T12:00:00.000Z');
    expect(formatted).toMatch(/^2027-06-15$/);

    const now = new Date('2026-01-15T12:00:00.000Z');
    expect(maxExpiryDateValue(now)).toBe('2027-07-15');
    expect(isExpiryDateWithinLimit('', now)).toBe(true);
    expect(isExpiryDateWithinLimit('bad', now)).toBe(false);
    expect(isExpiryDateWithinLimit('2026-99-99', now)).toBe(false);
    expect(isExpiryDateWithinLimit('2027-07-15', now)).toBe(true);
    expect(isExpiryDateWithinLimit('2027-07-16', now)).toBe(false);
  });
});

describe('profile form mapping and update diff', () => {
  it('maps user responses to form values and hides expiryDate for non-local users', () => {
    expect(userToFormValues(baseUser)).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      nickname: 'Countess',
      email: 'ada@sudosos.nl',
      active: true,
      ofAge: true,
      canGoIntoDebt: false,
      extensiveDataProcessing: true,
      expiryDate: '2027-06-15',
      productSelfService: false,
    });

    const memberWithStaleExpiry: UserResponse = {
      ...baseUser,
      type: 'MEMBER',
      lastName: '',
      nickname: undefined,
      email: undefined,
      ofAge: undefined,
      extensiveDataProcessing: undefined,
      productSelfService: undefined,
      expiryDate: '2027-06-15T00:00:00.000Z',
    };
    expect(userToFormValues(memberWithStaleExpiry)).toMatchObject({
      lastName: '',
      nickname: '',
      email: '',
      ofAge: false,
      extensiveDataProcessing: false,
      expiryDate: '',
      productSelfService: false,
    });
  });

  it('builds minimal diffs respecting field permissions and account types', () => {
    const initial = userToFormValues(baseUser);
    expect(buildUpdateUserDiff(baseUser, initial, () => true)).toBeNull();

    const edited = {
      ...initial,
      firstName: 'Grace',
      lastName: 'Hopper',
      nickname: '',
      email: 'grace@sudosos.nl',
      active: false,
      ofAge: false,
      canGoIntoDebt: true,
      extensiveDataProcessing: false,
      expiryDate: '',
      productSelfService: true,
    };

    expect(buildUpdateUserDiff(baseUser, edited, () => true)).toEqual({
      firstName: 'Grace',
      lastName: 'Hopper',
      nickname: '',
      email: 'grace@sudosos.nl',
      active: false,
      ofAge: false,
      canGoIntoDebt: true,
      extensiveDataProcessing: false,
      expiryDate: null,
    });

    expect(buildUpdateUserDiff(baseUser, edited, (field) => field === 'active')).toEqual({
      active: false,
    });

    expect(
      buildUpdateUserDiff(baseUser, { ...initial, expiryDate: '2027-08-01' }, () => true),
    ).toEqual({
      expiryDate: '2027-08-01T00:00:00.000Z',
    });

    const organ: UserResponse = {
      ...baseUser,
      type: 'ORGAN',
      expiryDate: null,
      productSelfService: false,
    };
    const organValues = { ...userToFormValues(organ), productSelfService: true, expiryDate: '2027-08-01' };
    expect(buildUpdateUserDiff(organ, organValues, () => true)).toEqual({
      productSelfService: true,
    });
  });
});

describe('fine calculations, currency parsing, and validation schemas', () => {
  it('computes fine summary and auto-clear predictions', () => {
    expect(computeFineSummary(undefined)).toEqual({
      grossCents: 0,
      waivedCents: 0,
      remainingCents: 0,
      nrFines: 0,
      fineSince: null,
    });

    const balance = makeBalance({
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      fineWaived: { amount: 200, currency: 'EUR', precision: 2 },
    });
    expect(computeFineSummary(balance)).toEqual({
      grossCents: 500,
      waivedCents: 200,
      remainingCents: 300,
      nrFines: 2,
      fineSince: '2026-10-01T00:00:00.000Z',
    });

    expect(
      computeFineSummary(
        makeBalance({
          fine: { amount: 200, currency: 'EUR', precision: 2 },
          fineWaived: { amount: 400, currency: 'EUR', precision: 2 },
        }),
      ).remainingCents,
    ).toBe(0);

    expect(willWaiverAutoClear(undefined, 100)).toBe(false);
    expect(willWaiverAutoClear(balance, 0)).toBe(false);
    expect(willWaiverAutoClear(balance, 500)).toBe(false);
    expect(willWaiverAutoClear(balance, 400)).toBe(false);

    const nearZeroBalance = makeBalance({
      amount: { amount: -150, currency: 'EUR', precision: 2 },
      fine: { amount: 500, currency: 'EUR', precision: 2 },
      fineWaived: { amount: 100, currency: 'EUR', precision: 2 },
    });
    expect(willWaiverAutoClear(nearZeroBalance, 250)).toBe(true);
    expect(willWaiverAutoClear(nearZeroBalance, 200)).toBe(false);
  });

  it('parses euro strings to cents and formats cents back', () => {
    expect(parseEurosToCents('12')).toBe(1200);
    expect(parseEurosToCents('12.5')).toBe(1250);
    expect(parseEurosToCents('12,34')).toBe(1234);
    expect(parseEurosToCents(' 0.01 ')).toBe(1);
    expect(parseEurosToCents('-1.00')).toBeNull();
    expect(parseEurosToCents('1.234')).toBeNull();
    expect(parseEurosToCents('abc')).toBeNull();
    expect(parseEurosToCents('')).toBeNull();
    expect(parseEurosToCents('9'.repeat(30))).toBeNull();

    expect(formatCentsForInput(0)).toBe('0.00');
    expect(formatCentsForInput(250)).toBe('2.50');
  });

  it('validates emails, strong passwords, PINs, and zod form schemas', () => {
    expect(isValidEmailFormat('ada@sudosos.nl')).toBe(true);
    expect(isValidEmailFormat('bad-email')).toBe(false);
    expect(isValidEmailFormat(`${'a'.repeat(55)}@sudosos.nl`)).toBe(false);

    expect(isStrongPassword('Abcdef1!')).toBe(true);
    expect(isStrongPassword('Abcde1!')).toBe(false);
    expect(isStrongPassword('abcdef1!')).toBe(false);
    expect(isStrongPassword('ABCDEF1!')).toBe(false);
    expect(isStrongPassword('Abcdefg!')).toBe(false);
    expect(isStrongPassword('Abcdef12')).toBe(false);

    expect(isValidPin('0000')).toBe(true);
    expect(isValidPin('9999')).toBe(true);
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('12345')).toBe(false);
    expect(isValidPin('12ab')).toBe(false);

    const validCreate = createAccountSchema.safeParse({
      type: 'LOCAL_USER',
      firstName: 'Ada',
      lastName: 'Lovelace',
      nickname: '',
      email: 'ada@sudosos.nl',
      ofAge: true,
      canGoIntoDebt: false,
      activateImmediately: true,
    });
    expect(validCreate.success).toBe(true);

    const invalidCreate = createAccountSchema.safeParse({
      type: 'LOCAL_USER',
      firstName: '   ',
      lastName: 'x'.repeat(65),
      nickname: 'y'.repeat(65),
      email: 'not-an-email',
      ofAge: false,
      canGoIntoDebt: false,
      activateImmediately: false,
    });
    expect(invalidCreate.success).toBe(false);

    expect(pinFormSchema.safeParse({ pin: '1234' }).success).toBe(true);
    expect(pinFormSchema.safeParse({ pin: '12' }).success).toBe(false);
    expect(nfcFormSchema.safeParse({ nfcCode: '04AABB' }).success).toBe(true);
    expect(nfcFormSchema.safeParse({ nfcCode: '   ' }).success).toBe(false);
    expect(localPasswordFormSchema.safeParse({ password: 'Str0ng!Password' }).success).toBe(true);
    expect(localPasswordFormSchema.safeParse({ password: 'weak' }).success).toBe(false);
  });
});

describe('reopening an account', () => {
  it('names what makes each kind of account active again', () => {
    expect(reopenActivation({ type: 'MEMBER' })).toBe('gewis');
    expect(reopenActivation({ type: 'LOCAL_USER', memberId: 7702 })).toBe('gewis');
    expect(reopenActivation({ type: 'LOCAL_USER' })).toBe('manual');
    expect(reopenActivation({ type: 'INVOICE' })).toBe('manual');
    expect(reopenActivation({ type: 'ORGAN' })).toBe('directory');
    expect(reopenActivation({ type: 'INTEGRATION' })).toBe('directory');
  });

  it.each([
    [409, 'EMAIL_ALREADY_IN_USE', 'emailInUse'],
    [409, 'USER_NOT_DELETED', 'notDeleted'],
    [400, 'INVALID_USER_TYPE', 'invalidType'],
    [404, 'USER_NOT_FOUND', 'failed'],
  ])('explains %i %s', (status, code, problem) => {
    expect(reopenProblem(new ApiError(status, 'x', { code }))).toBe(problem);
  });
});

describe('saveProblem', () => {
  it('tells failures that need another action from the rest', () => {
    expect(saveProblem(new ApiError(409, 'x', { code: 'API_KEY_ACCOUNT_NAME' }))).toBe(
      'apiKeyNameError',
    );
    expect(saveProblem(new ApiError(409, 'x', { code: 'PAYOUT_REQUEST_OPEN' }))).toBe(
      'payoutRequestOpenError',
    );
    expect(saveProblem(new ApiError(409, 'x', { code: 'EMAIL_ALREADY_IN_USE' }))).toBe(
      'emailInUseError',
    );
    expect(saveProblem(new Error('offline'))).toBe('saveError');
  });
});
