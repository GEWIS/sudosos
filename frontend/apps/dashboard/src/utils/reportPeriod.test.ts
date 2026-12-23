import { describe, expect, it } from 'vitest';

import { formatReportPeriod, toReportPeriod } from './reportPeriod';

// The date picker returns local midnight of the picked day.
const day = (month: number, date: number) => new Date(2026, month - 1, date);

describe('toReportPeriod', () => {
  it('runs from Dutch midnight of the first day to Dutch midnight after the last day', () => {
    expect(toReportPeriod(day(1, 1), day(1, 31))).toEqual({
      fromDate: '2025-12-31T23:00:00.000Z',
      toDate: '2026-01-31T23:00:00.000Z',
    });
  });

  it('follows the change to summer time', () => {
    expect(toReportPeriod(day(3, 29), day(3, 31))).toEqual({
      fromDate: '2026-03-28T23:00:00.000Z',
      toDate: '2026-03-31T22:00:00.000Z',
    });
  });

  it('follows the change to winter time', () => {
    expect(toReportPeriod(day(10, 25), day(10, 25))).toEqual({
      fromDate: '2026-10-24T22:00:00.000Z',
      toDate: '2026-10-25T23:00:00.000Z',
    });
  });
});

describe('formatReportPeriod', () => {
  it('shows the first and last Dutch day of the period', () => {
    expect(formatReportPeriod('2026-02-28T23:00:00.000Z', '2026-03-31T22:00:00.000Z')).toBe('2026-03-01 – 2026-03-31');
  });
});
