import { describe, expect, it } from 'vitest';
import type { LedgerEntry, UnreadableEntry } from './describe.pure';
import { groupByDay } from './group.pure';

function entry(n: number, date?: string): LedgerEntry | UnreadableEntry {
  if (date === undefined) return { key: `transfer-${n}`, kind: 'unreadable', reason: 'missingPayload' };
  return { key: `transfer-${n}`, kind: 'topUp', cents: 100, date, record: {} as never };
}

const AMS = 'Europe/Amsterdam';

describe('groupByDay', () => {
  it('splits 23:30 and 00:30 into two days in Europe/Amsterdam', () => {
    // 22:30Z is 23:30 on 1 Dec in Amsterdam (CET); 23:30Z is 00:30 on 2 Dec.
    const groups = groupByDay(
      [entry(2, '2026-12-01T23:30:00Z'), entry(1, '2026-12-01T22:30:00Z')],
      new Date('2026-12-10T12:00:00Z'),
      AMS,
    );
    expect(groups.map((g) => g.day)).toEqual(['2026-12-02', '2026-12-01']);
    expect(groups.map((g) => g.entries.length)).toEqual([1, 1]);
  });

  it('labels today and yesterday relative to now', () => {
    const groups = groupByDay(
      [
        entry(3, '2026-12-10T08:00:00Z'),
        entry(2, '2026-12-09T08:00:00Z'),
        entry(1, '2026-12-01T08:00:00Z'),
      ],
      new Date('2026-12-10T12:00:00Z'),
      AMS,
    );
    expect(groups.map((g) => g.label)).toEqual(['today', 'yesterday', 'date']);
  });

  it('uses the zone for today, not UTC', () => {
    // 23:30Z on 9 Dec is already 10 Dec in Amsterdam.
    const groups = groupByDay([entry(1, '2026-12-09T23:30:00Z')], new Date('2026-12-10T12:00:00Z'), AMS);
    expect(groups[0]).toMatchObject({ day: '2026-12-10', label: 'today' });
  });

  it('keeps order and groups several entries of one day', () => {
    const groups = groupByDay(
      [entry(2, '2026-12-10T10:00:00Z'), entry(1, '2026-12-10T08:00:00Z')],
      new Date('2026-12-10T12:00:00Z'),
      AMS,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.entries.map((e) => e.key)).toEqual(['transfer-2', 'transfer-1']);
  });

  it('places entries without a date in the surrounding group', () => {
    const groups = groupByDay(
      [entry(3, '2026-12-10T10:00:00Z'), entry(2), entry(1, '2026-12-09T10:00:00Z')],
      new Date('2026-12-10T12:00:00Z'),
      AMS,
    );
    expect(groups.map((g) => g.entries.map((e) => e.key))).toEqual([
      ['transfer-3', 'transfer-2'],
      ['transfer-1'],
    ]);
  });

  it('puts leading dateless entries in a group of their own', () => {
    const groups = groupByDay([entry(1), entry(2, '2026-12-10T10:00:00Z')], new Date('2026-12-10T12:00:00Z'), AMS);
    expect(groups.map((g) => g.day)).toEqual(['', '2026-12-10']);
  });

  it('handles an empty list', () => {
    expect(groupByDay([], new Date(), AMS)).toEqual([]);
  });
});
