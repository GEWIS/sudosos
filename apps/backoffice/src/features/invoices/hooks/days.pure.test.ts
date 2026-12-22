import { describe, expect, it } from 'vitest';
import {
  addDays,
  amsterdamToday,
  dayStartIso,
  dueDay,
  invoiceDateToIso,
  isDay,
  isoToDay,
  startOfMonth,
  tillDayToExclusiveIso,
} from './days.pure';

describe('invoice days', () => {
  it('sends a till day as the start of the next Amsterdam day', () => {
    expect(tillDayToExclusiveIso('2026-12-21')).toBe('2026-12-21T23:00:00.000Z');
    expect(tillDayToExclusiveIso('2026-03-29')).toBe('2026-03-29T22:00:00.000Z');
    expect(tillDayToExclusiveIso('2026-10-25')).toBe('2026-10-25T23:00:00.000Z');
  });

  it('starts a day at Amsterdam midnight, also on the clock change days', () => {
    expect(dayStartIso('2026-07-01')).toBe('2026-06-30T22:00:00.000Z');
    expect(dayStartIso('2026-03-29')).toBe('2026-03-28T23:00:00.000Z');
    expect(dayStartIso('2026-10-25')).toBe('2026-10-24T22:00:00.000Z');
  });

  it('sends an invoice date as noon in Amsterdam', () => {
    expect(invoiceDateToIso('2026-01-15')).toBe('2026-01-15T11:00:00.000Z');
    expect(invoiceDateToIso('2026-03-29')).toBe('2026-03-29T10:00:00.000Z');
    expect(invoiceDateToIso('2026-10-25')).toBe('2026-10-25T11:00:00.000Z');
  });

  it('reads the Amsterdam day of an instant', () => {
    expect(isoToDay('2026-12-31T23:00:00.000Z')).toBe('2027-01-01');
    expect(isoToDay('2026-06-30T21:59:59.999Z')).toBe('2026-06-30');
    expect(amsterdamToday(new Date('2026-06-30T22:00:00.000Z'))).toBe('2026-07-01');
  });

  it('adds calendar days and finds the start of the month', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(startOfMonth('2026-12-22')).toBe('2026-12-01');
  });

  it('puts the due date 30 days after the invoice day', () => {
    expect(dueDay('2026-12-15T11:00:00.000Z')).toBe('2027-01-14');
  });

  it('rejects the years a date input passes through while a year is typed', () => {
    expect(isDay('1900-01-01')).toBe(true);
    for (const value of ['0002-12-21', '0020-12-21', '0202-12-21', '1899-12-31']) {
      expect(isDay(value)).toBe(false);
    }
  });

  it('accepts only existing calendar days', () => {
    expect(isDay('2028-02-29')).toBe(true);
    for (const value of ['2026-02-31', '2026-13-01', '2026-1-1', 'today', '', 20260101, undefined]) {
      expect(isDay(value)).toBe(false);
    }
  });
});
