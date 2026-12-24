import { describe, expect, it } from 'vitest';
import {
  describePeriod,
  fiscalYearLabel,
  fiscalYearOf,
  fiscalYearPeriod,
  fiscalYearsUntil,
  monthPeriod,
  monthsOfFiscalYear,
  parsePeriod,
} from './period.pure';

describe('fiscal years', () => {
  it('runs from 1 July to 30 June and is named after both years', () => {
    expect(fiscalYearOf('2024-06-30')).toBe(2024);
    expect(fiscalYearOf('2024-07-01')).toBe(2025);
    expect(fiscalYearPeriod(2025)).toEqual({ since: '2024-07-01', until: '2025-06-30' });
    expect(fiscalYearLabel(2025)).toBe('2024/2025');
  });

  it('offers every year since 2022/2023, newest first', () => {
    expect(fiscalYearsUntil('2026-12-24')).toEqual([2027, 2026, 2025, 2024, 2023]);
    expect(fiscalYearsUntil('2020-01-01')).toHaveLength(1);
  });

  it('offers the months of a year that have started', () => {
    expect(monthsOfFiscalYear(2025, '2026-12-24')).toHaveLength(12);
    expect(monthsOfFiscalYear(2027, '2026-09-01')).toEqual(['2026-07', '2026-08', '2026-09']);
  });

  it('ends a month on its last day, also in a leap year', () => {
    expect(monthPeriod('2024-02')).toEqual({ since: '2024-02-01', until: '2024-02-29' });
    expect(monthPeriod('2024-12')).toEqual({ since: '2024-12-01', until: '2024-12-31' });
  });
});

describe('describePeriod', () => {
  it('recognises a year, a month and own dates', () => {
    expect(describePeriod({ since: '2024-07-01', until: '2025-06-30' })).toEqual({
      fiscalYear: 2025,
      month: undefined,
      isWholeFiscalYear: true,
    });
    expect(describePeriod({ since: '2024-10-01', until: '2024-10-31' })).toMatchObject({
      fiscalYear: 2025,
      month: '2024-10',
      isWholeFiscalYear: false,
    });
    expect(describePeriod({ since: '2024-10-01', until: '2024-10-30' }).month).toBeUndefined();
    expect(describePeriod({ since: '2024-06-01', until: '2024-07-31' })).toEqual({ isWholeFiscalYear: false });
  });
});

describe('parsePeriod', () => {
  it('falls back to the current fiscal year for a missing, invalid or reversed period', () => {
    const current = { since: '2026-07-01', until: '2027-06-30' };
    const today = '2026-12-24';
    expect(parsePeriod('2024-10-01', '2024-10-31', today)).toEqual({ since: '2024-10-01', until: '2024-10-31' });
    expect(parsePeriod(undefined, undefined, today)).toEqual(current);
    expect(parsePeriod('2024-10-01', undefined, today)).toEqual(current);
    expect(parsePeriod('2024-10-31', '2024-10-01', today)).toEqual(current);
    expect(parsePeriod('2026-12-25', '2027-01-01', today)).toEqual(current);
    expect(parsePeriod('2024-02-30', '2024-10-01', today)).toEqual(current);
  });
});
