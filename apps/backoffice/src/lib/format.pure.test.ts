import { describe, expect, it } from 'vitest';
import {
  formatDateOnly,
  formatDateTime,
  formatEurosFromCents,
  parsePositiveId,
  searchRecord,
  userFullName,
} from './format.pure';

describe('backoffice formatting', () => {
  it('formats dates, money, names, and search records with fallbacks', () => {
    expect(formatDateTime('2026-12-22T10:00:00.000Z', 'en')).not.toBe('');
    expect(formatDateTime('2025-03-31T22:30:00.000Z', 'en', 'Europe/Amsterdam')).toContain('Apr 1, 2025');
    expect(formatDateTime(undefined, 'en')).toBe('');
    expect(formatDateTime('not-a-date', 'en')).toBe('');
    expect(formatDateOnly('2026-12-22T10:00:00.000Z', 'en')).not.toBe('');
    expect(formatDateOnly(undefined, 'en')).toBe('');
    expect(formatDateOnly('not-a-date', 'en')).toBe('');

    expect(formatEurosFromCents(500, 'en')).toContain('5.00');
    expect(formatEurosFromCents(500, 'nl')).toContain('5,00');

    expect(userFullName(undefined)).toBe('');
    expect(userFullName({ id: 1, firstName: ' Anna ', lastName: ' Alpha ' })).toBe('Anna Alpha');
    expect(userFullName({ id: 2, firstName: '  ', lastName: '', nickname: ' Nick ' })).toBe('Nick');
    expect(userFullName({ id: 3, firstName: '', lastName: '' })).toBe('#3');

    expect(searchRecord({ empty: undefined, filled: '1', other: undefined })).toEqual({ filled: '1' });
    expect(searchRecord({})).toEqual({});
  });

  it('parses positive ids from numbers and strings only', () => {
    expect(parsePositiveId(7)).toBe(7);
    expect(parsePositiveId('7')).toBe(7);
    expect(parsePositiveId(0)).toBeNull();
    expect(parsePositiveId(-1)).toBeNull();
    expect(parsePositiveId(1.5)).toBeNull();
    expect(parsePositiveId('0')).toBeNull();
    expect(parsePositiveId('abc')).toBeNull();
    expect(parsePositiveId(undefined)).toBeNull();
    expect(parsePositiveId(null)).toBeNull();
  });
});
