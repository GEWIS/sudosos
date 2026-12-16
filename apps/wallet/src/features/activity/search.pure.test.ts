import { describe, expect, it } from 'vitest';
import { activitySearchSchema, monthRange, monthValue, pageCount } from './search.pure';

describe('activitySearchSchema', () => {
  it('page 0, -1 and abc fall back to 1', () => {
    for (const page of ['0', '-1', 'abc', '1.5', '', undefined]) {
      expect(activitySearchSchema.parse({ page }).page).toBe(1);
    }
    expect(activitySearchSchema.parse({}).page).toBe(1);
    expect(activitySearchSchema.parse({ page: '3' }).page).toBe(3);
  });

  it('malformed entry is dropped', () => {
    for (const entry of ['transaction-', 'transfer-x', 'purchase-1', 'transfer-12 ', 'transfer--1', 'transfer-1e3', 5, ['transfer-1']]) {
      expect(activitySearchSchema.parse({ entry }).entry).toBeUndefined();
    }
  });

  it('invalid fromDate is dropped', () => {
    const parsed = activitySearchSchema.parse({ fromDate: 'yesterday', tillDate: '2026-02-01T00:00:00+01:00' });
    expect(parsed.fromDate).toBeUndefined();
    expect(parsed.tillDate).toBe('2026-02-01T00:00:00+01:00');
  });

  it('transfer-12 is kept', () => {
    expect(activitySearchSchema.parse({ entry: 'transfer-12' }).entry).toBe('transfer-12');
    expect(activitySearchSchema.parse({ entry: 'transaction-7' }).entry).toBe('transaction-7');
  });
});

describe('month range', () => {
  it('spans the first day to the first day of the next month and round-trips', () => {
    const { fromDate, tillDate } = monthRange(2026, 11);
    expect(new Date(fromDate).getTime()).toBe(new Date(2026, 11, 1).getTime());
    expect(new Date(tillDate).getTime()).toBe(new Date(2027, 0, 1).getTime());
    expect(fromDate).toMatch(/T00:00:00[+-]\d\d:\d\d$/);
    expect(monthValue(fromDate, tillDate)).toBe('2026-12');
    expect(monthValue(fromDate, fromDate)).toBeUndefined();
    expect(monthValue('junk', tillDate)).toBeUndefined();
  });

  it('counts at least one page', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(45, 20)).toBe(3);
  });
});
