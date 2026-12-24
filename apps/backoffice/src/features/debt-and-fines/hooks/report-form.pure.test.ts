import { describe, expect, it } from 'vitest';
import {
  checkReportPeriod,
  lastReportEnd,
  numberPdfVersions,
  referenceFormSchema,
  UNTOUCHED_PERIOD,
} from './report-form.pure';

describe('report period', () => {
  const NOW = Date.parse('2026-05-10T12:05:09.700Z');
  const LAST_END = '2026-04-30T09:15:42.000Z';

  it('sends March as the start of 1 March and the start of 1 April in Amsterdam', () => {
    expect(
      checkReportPeriod({ from: '2025-03-01T00:00', until: '2025-04-01T00:00' }, null, NOW),
    ).toEqual({
      range: { fromDate: '2025-02-28T23:00:00.000Z', toDate: '2025-03-31T22:00:00.000Z' },
    });
  });

  it('runs from the exact end of the last report until now when nothing was changed', () => {
    const range = { fromDate: LAST_END, toDate: '2026-05-10T12:05:09.000Z' };
    expect(checkReportPeriod(UNTOUCHED_PERIOD, LAST_END, NOW)).toEqual({ range });
    expect(checkReportPeriod({ from: '2026-04-30T11:15', until: null }, LAST_END, NOW)).toEqual({
      range,
    });
  });

  it('takes the latest end and ignores cancelled reports', () => {
    expect(
      lastReportEnd([
        { toDate: '2026-02-01T00:00:00.000Z', cancelledAt: null },
        { toDate: LAST_END, cancelledAt: null },
        { toDate: '2026-05-01T00:00:00.000Z', cancelledAt: '2026-05-02T00:00:00.000Z' },
      ]),
    ).toBe(LAST_END);
    expect(lastReportEnd([])).toBeNull();
  });

  it.each([
    [{ from: null, until: null }, 'incomplete'],
    [{ from: '2026-05-01T00:00', until: '' }, 'incomplete'],
    [{ from: '2026-05-01T00:00', until: '2026-05-10T14:06' }, 'future'],
    [{ from: '2026-05-05T00:00', until: '2026-05-05T00:00' }, 'reversed'],
    [{ from: '2026-05-05T00:00', until: '2026-05-04T00:00' }, 'reversed'],
  ])('refuses %o as %s', (draft, problem) => {
    expect(checkReportPeriod(draft, null, NOW)).toEqual({ problem });
  });
});

describe('report reference', () => {
  it('trims before it checks the length', () => {
    const longest = 'a'.repeat(255);
    expect(referenceFormSchema.parse({ reference: `  ${longest}  ` }).reference).toBe(longest);
    expect(referenceFormSchema.safeParse({ reference: `${longest}a` }).success).toBe(false);
    expect(referenceFormSchema.safeParse({ reference: '   ' }).success).toBe(false);
  });
});

describe('PDF versions', () => {
  it('numbers the oldest as 1 and lists the newest first, also within the same second', () => {
    const versions = [
      { id: 9, createdAt: '2026-05-02T10:00:00.000Z' },
      { id: 4, createdAt: '2026-05-01T10:00:00.000Z' },
      { id: 8, createdAt: '2026-05-02T10:00:00.000Z' },
    ];
    expect(numberPdfVersions(versions).map(({ id, version }) => [id, version])).toEqual([
      [9, 3],
      [8, 2],
      [4, 1],
    ]);
  });
});
