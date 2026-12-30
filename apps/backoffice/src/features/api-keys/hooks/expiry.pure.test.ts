import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addMonths,
  apiKeyStatus,
  chooseExpiry,
  currentExpiry,
  DEFAULT_EXPIRY,
  dutchDay,
  expiryDay,
  expirySchema,
  formatDay,
  wasUsedRecently,
} from './expiry.pure';

const TODAY = '2026-12-26';

describe('dutchDay', () => {
  it('turns to the next day at Dutch midnight, in winter and in summer', () => {
    expect(dutchDay('2026-12-26T22:59:59Z')).toBe('2026-12-26');
    expect(dutchDay('2026-12-26T23:00:00Z')).toBe('2026-12-27');
    expect(dutchDay('2026-07-01T21:59:59Z')).toBe('2026-07-01');
    expect(dutchDay('2026-07-01T22:00:00Z')).toBe('2026-07-02');
    expect(dutchDay()).toBe('');
  });
});

describe('expiryDay', () => {
  it('counts months, and stops at the last day of a shorter month', () => {
    expect(expiryDay({ choice: 'months3', date: '' }, TODAY)).toBe('2027-03-26');
    expect(expiryDay({ choice: 'months6', date: '' }, TODAY)).toBe('2027-06-26');
    expect(expiryDay({ choice: 'year', date: '' }, TODAY)).toBe('2027-12-26');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('keeps the chosen date, and has none for a key that never expires', () => {
    expect(expiryDay({ choice: 'date', date: '2027-01-05' }, TODAY)).toBe('2027-01-05');
    expect(expiryDay({ choice: 'never', date: '' }, TODAY)).toBeNull();
  });

  it('starts another date at the day that was chosen before', () => {
    expect(chooseExpiry(DEFAULT_EXPIRY, 'date', TODAY)).toEqual({ choice: 'date', date: '2027-12-26' });
    expect(chooseExpiry({ choice: 'never', date: '' }, 'date', TODAY).date).toBe('');
    expect(chooseExpiry({ choice: 'date', date: '2027-01-05' }, 'never', TODAY).date).toBe('');
  });
});

describe('currentExpiry', () => {
  it('starts with the current choice, and with a year for an expired key', () => {
    expect(currentExpiry({ expired: false, expiresOn: null }).choice).toBe('never');
    expect(currentExpiry({ expired: false, expiresOn: '2027-01-05' })).toEqual({
      choice: 'date',
      date: '2027-01-05',
    });
    expect(currentExpiry({ expired: true, expiresOn: '2026-12-25' })).toEqual(DEFAULT_EXPIRY);
  });
});

describe('expirySchema', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T23:30:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const problem = (date: string) =>
    expirySchema.safeParse({ choice: 'date', date }).error?.issues.map(({ message }) => message);

  it('accepts today in Dutch time and refuses the day before', () => {
    expect(problem('2026-12-27')).toBeUndefined();
    expect(problem('2026-12-26')).toEqual(['datePast']);
    expect(problem('')).toEqual(['dateRequired']);
  });

  it('asks for no date with another choice', () => {
    expect(expirySchema.safeParse({ choice: 'never', date: '' }).success).toBe(true);
  });
});

describe('apiKeyStatus', () => {
  it('warns from 30 days before, and leaves expiring to the server', () => {
    const active = { active: true, expired: false };
    expect(apiKeyStatus({ ...active, expiresOn: null }, TODAY)).toBe('active');
    expect(apiKeyStatus({ ...active, expiresOn: '2027-01-26' }, TODAY)).toBe('active');
    expect(apiKeyStatus({ ...active, expiresOn: '2027-01-25' }, TODAY)).toBe('expiring');
    expect(apiKeyStatus({ ...active, expiresOn: TODAY }, TODAY)).toBe('expiring');
    expect(apiKeyStatus({ active: true, expired: true, expiresOn: '2026-12-25' }, TODAY)).toBe('expired');
    expect(apiKeyStatus({ active: false, expired: true, expiresOn: '2026-12-25' }, TODAY)).toBe('expired');
    expect(apiKeyStatus({ active: false, expired: false, expiresOn: TODAY }, TODAY)).toBe('inactive');
  });
});

describe('wasUsedRecently', () => {
  it('looks back seven days', () => {
    expect(wasUsedRecently('2026-12-19T12:00:00Z', TODAY)).toBe(true);
    expect(wasUsedRecently('2026-12-18T12:00:00Z', TODAY)).toBe(false);
    expect(wasUsedRecently(null, TODAY)).toBe(false);
  });
});

describe('formatDay', () => {
  it('shows the same day everywhere, and nothing without a valid day', () => {
    expect(formatDay('2027-12-26', 'en-GB')).toBe('26 Dec 2027');
    expect(formatDay('', 'en-GB')).toBe('');
  });
});
