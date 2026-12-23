import { describe, expect, it } from 'vitest';
import { formatDateText, monthDays, parseDateText, shiftMonths } from './calendar.pure';

describe('typed dates', () => {
  it('reads day first, in the usual notations, with a 24-hour time', () => {
    expect(parseDateText('3/12/2026', false)).toBe('2026-12-03');
    expect(parseDateText('03-12-2026', false)).toBe('2026-12-03');
    expect(parseDateText('2026-12-03', false)).toBe('2026-12-03');
    expect(parseDateText('03/12/2026 9:05', true)).toBe('2026-12-03T09:05');
    expect(parseDateText(formatDateText('2026-12-03T23:59'), true)).toBe('2026-12-03T23:59');
  });

  it('refuses dates and times that do not exist or are incomplete', () => {
    for (const text of ['', '31/02/2026', '12/2026', '03/12/26', '03/12/2026 10:00']) {
      expect(parseDateText(text, false), text).toBeNull();
    }
    for (const text of ['03/12/2026', '03/12/2026 24:00', '03/12/2026 10:60', '03/12/2026 1']) {
      expect(parseDateText(text, true), text).toBeNull();
    }
  });
});

describe('calendar', () => {
  it('starts weeks on Monday', () => {
    expect(monthDays('2026-03-15')[0]).toBe('2026-02-23');
    expect(monthDays('2026-06-15')[0]).toBe('2026-06-01');
  });

  it('stays in the next month when that month is shorter', () => {
    expect(shiftMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(shiftMonths('2026-01-15', -1)).toBe('2025-12-15');
  });
});
