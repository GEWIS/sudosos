import { describe, expect, it } from 'vitest';
import {
  amsterdamDayOf,
  amsterdamDayStartIso,
  dateRangeBounds,
  parsePeriodEdge,
  periodEdgeDay,
  shiftLocalDate,
  transferPeriodBounds,
} from './period.pure';

describe('Dutch days', () => {
  it('starts a day at Dutch midnight in winter, summer and on both clock changes', () => {
    expect(amsterdamDayStartIso('2026-12-22')).toBe('2026-12-21T23:00:00.000Z');
    expect(amsterdamDayStartIso('2026-06-22')).toBe('2026-06-21T22:00:00.000Z');
    expect(amsterdamDayStartIso('2026-03-29')).toBe('2026-03-28T23:00:00.000Z');
    expect(amsterdamDayStartIso('2026-03-30')).toBe('2026-03-29T22:00:00.000Z');
    expect(amsterdamDayStartIso('2026-10-25')).toBe('2026-10-24T22:00:00.000Z');
    expect(amsterdamDayStartIso('2026-10-26')).toBe('2026-10-25T23:00:00.000Z');
    expect(amsterdamDayStartIso('2026-02-30')).toBeUndefined();
  });

  it('finds the Dutch day of an instant', () => {
    expect(amsterdamDayOf('2026-06-30T21:59:59.999Z')).toBe('2026-06-30');
    expect(amsterdamDayOf('2026-06-30T22:00:00.000Z')).toBe('2026-07-01');
    expect(amsterdamDayOf('not a date')).toBeUndefined();
  });

  it('moves a day across months and years', () => {
    expect(shiftLocalDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftLocalDate('2028-03-01', -1)).toBe('2028-02-29');
    expect(shiftLocalDate('2026-02-30', 1)).toBeUndefined();
  });
});

describe('period edges', () => {
  it('accepts a day or an instant and drops anything else', () => {
    expect(parsePeriodEdge(' 2026-12-22 ')).toBe('2026-12-22');
    expect(parsePeriodEdge('2026-12-22T10:00:00Z')).toBe('2026-12-22T10:00:00.000Z');
    expect(parsePeriodEdge('2026-12-22T10:00:00.5Z')).toBe('2026-12-22T10:00:00.500Z');
    for (const value of ['2026-02-30', '2026-12-22T25:00:00Z', '2026-12-22T10:00', 'x', 5, undefined]) {
      expect(parsePeriodEdge(value)).toBeUndefined();
    }
  });

  it('shows an instant as its Dutch day', () => {
    expect(periodEdgeDay('2026-06-30T22:00:00.000Z')).toBe('2026-07-01');
    expect(periodEdgeDay('2026-06-30')).toBe('2026-06-30');
    expect(periodEdgeDay('x')).toBeUndefined();
    expect(periodEdgeDay(undefined)).toBeUndefined();
  });
});

describe('period bounds', () => {
  it('covers whole Dutch days, with the last day included', () => {
    expect(dateRangeBounds('2026-12-22', '2026-12-22')).toEqual({
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: '2026-12-22T23:00:00.000Z',
    });
    expect(dateRangeBounds('2026-12-22', undefined)).toEqual({
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: undefined,
    });
    expect(dateRangeBounds(undefined, 'invalid')).toEqual({ fromDate: undefined, tillDate: undefined });
  });

  it('counts a transfer dated at midnight in the period that just ended', () => {
    const june = transferPeriodBounds('2026-06-01', '2026-06-30');
    const july = transferPeriodBounds('2026-07-01', '2026-07-31');
    const junePayout = Date.parse('2026-06-30T22:00:00.000Z');
    expect(junePayout).toBeLessThan(Date.parse(june.tillDate!));
    expect(junePayout).toBeLessThan(Date.parse(july.fromDate!));
    expect(june.tillDate).toBe(july.fromDate);
  });

  it('uses an instant exactly as given', () => {
    const since = '2026-09-30T10:00:00.000Z';
    const until = '2026-10-22T10:00:01.000Z';
    expect(transferPeriodBounds(since, until)).toEqual({ fromDate: since, tillDate: until });
    expect(dateRangeBounds(since, until)).toEqual({ fromDate: since, tillDate: until });
  });
});
