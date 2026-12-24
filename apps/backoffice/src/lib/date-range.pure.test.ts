import { describe, expect, it } from 'vitest';
import {
  currentMonthKey,
  formatIsoDateForDisplay,
  localTodayIso,
  monthCalendar,
  monthKeyOfIso,
  monthLabel,
  normalizeDateRange,
  shiftMonthKey,
  weekdayLabels,
} from './date-range.pure';

describe('date-range.pure', () => {
  it('formats and derives ISO dates and months', () => {
    expect(formatIsoDateForDisplay('2026-11-02')).toBe('02/11/2026');
    expect(formatIsoDateForDisplay('2026-02-30')).toBe('');
    expect(formatIsoDateForDisplay(undefined)).toBe('');
    expect(localTodayIso(new Date(2026, 11, 22))).toBe('2026-12-22');
    expect(currentMonthKey(new Date(2026, 0, 5))).toBe('2026-01');
    expect(monthKeyOfIso('2026-11-02')).toBe('2026-11');
    expect(monthKeyOfIso('bad')).toBeUndefined();
    expect(monthLabel('2026-11', 'en')).toMatch(/November 2026/i);
    expect(monthLabel('bad', 'en')).toBe('bad');
    expect(weekdayLabels('en')).toHaveLength(7);
  });

  it('shifts months across year boundaries', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthKey('2026-11', 0)).toBe('2026-11');
    expect(shiftMonthKey('bad', 1)).toBe('bad');
  });

  it('builds Monday-first six-week calendars and normalizes ranges', () => {
    const cells = monthCalendar('2026-11');
    expect(cells).toHaveLength(42);
    expect(cells[0]).toEqual({ iso: '2026-10-26', day: 26, inMonth: false });
    expect(cells[6]).toEqual({ iso: '2026-11-01', day: 1, inMonth: true });
    expect(cells[41]).toEqual({ iso: '2026-12-06', day: 6, inMonth: false });
    expect(monthCalendar('bad')).toEqual([]);
    expect(normalizeDateRange('2026-11-02', '2026-11-30')).toEqual({
      since: '2026-11-02',
      until: '2026-11-30',
    });
    expect(normalizeDateRange('2026-11-30', '2026-11-02')).toEqual({
      since: '2026-11-02',
      until: '2026-11-30',
    });
  });
});
