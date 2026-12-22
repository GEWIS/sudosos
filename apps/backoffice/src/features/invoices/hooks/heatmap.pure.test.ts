import type { TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  ALL_UNINVOICED_FROM,
  buildPurchaseHeatmap,
  defaultRangeForRecipient,
  displayedPeriodRange,
  matchedPurchaseSpan,
  presetRange,
} from './heatmap.pure';

function tx(id: number, createdAt: string, cents: number): TransactionResponse {
  return {
    id,
    createdAt,
    totalPriceInclVat: { amount: cents, currency: 'EUR', precision: 2 },
  } as unknown as TransactionResponse;
}

describe('invoice date presets', () => {
  it('computes each preset range cleanly, including Jan to Dec year rollover', () => {
    expect(presetRange('all', '2026-04-20')).toEqual({ from: ALL_UNINVOICED_FROM, till: '' });
    expect(presetRange('thisMonth', '2026-04-20')).toEqual({ from: '2026-04-01', till: '' });
    expect(presetRange('lastMonth', '2026-04-20')).toEqual({
      from: '2026-03-01',
      till: '2026-03-31',
    });
    expect(presetRange('lastMonth', '2026-01-15')).toEqual({
      from: '2025-12-01',
      till: '2025-12-31',
    });
    expect(presetRange('lastMonth', '2028-03-10')).toEqual({
      from: '2028-02-01',
      till: '2028-02-29',
    });
    expect(presetRange('last90', '2026-04-20')).toEqual({ from: '2026-01-20', till: '' });
  });

  it('starts sinceLast the day after the last invoice in Amsterdam, or falls back to this month', () => {
    expect(presetRange('sinceLast', '2026-04-20', '2026-03-15T11:00:00.000Z')).toEqual({
      from: '2026-03-16',
      till: '',
    });
    expect(presetRange('sinceLast', '2026-04-20', '2026-12-31T23:00:00.000Z')).toEqual({
      from: '2027-01-02',
      till: '',
    });
    expect(presetRange('sinceLast', '2026-04-20', null)).toEqual({ from: '2026-04-01', till: '' });
    expect(presetRange('sinceLast', '2026-04-20', 'not-a-date')).toEqual({
      from: '2026-04-01',
      till: '',
    });
  });

  it('defaults invoice accounts to all uninvoiced and other account types to this month', () => {
    expect(defaultRangeForRecipient('INVOICE', '2026-04-20')).toEqual({
      from: '2000-01-01',
      till: '',
      preset: 'all',
    });
    for (const type of ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN']) {
      expect(defaultRangeForRecipient(type, '2026-04-20')).toEqual({
        from: '2026-04-01',
        till: '',
        preset: 'thisMonth',
      });
    }
  });
});

describe('buildPurchaseHeatmap', () => {
  it('returns an empty daily heatmap when there are no purchases', () => {
    expect(buildPurchaseHeatmap([])).toEqual({ granularity: 'day', buckets: [] });
  });

  it('groups by Amsterdam day, sorts chronologically, and scales intensity 1..4', () => {
    const result = buildPurchaseHeatmap([
      tx(3, '2026-12-10T20:00:00.000Z', 400),
      tx(1, '2026-12-01T23:30:00.000Z', 100),
      tx(2, '2026-12-02T12:00:00.000Z', 100),
      tx(4, '2026-12-05T12:00:00.000Z', 300),
      tx(5, '2026-12-03T12:00:00.000Z', 50),
    ]);

    expect(result.granularity).toBe('day');
    expect(result.buckets).toEqual([
      { key: '2026-12-02', count: 2, totalCents: 200, ids: [1, 2], intensity: 2 },
      { key: '2026-12-03', count: 1, totalCents: 50, ids: [5], intensity: 1 },
      { key: '2026-12-05', count: 1, totalCents: 300, ids: [4], intensity: 3 },
      { key: '2026-12-10', count: 1, totalCents: 400, ids: [3], intensity: 4 },
    ]);
  });

  it('switches to monthly buckets when distinct days exceed 14', () => {
    const items = Array.from({ length: 15 }, (_, index) =>
      tx(index + 1, `2026-12-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`, 100),
    );
    const result = buildPurchaseHeatmap(items);

    expect(result.granularity).toBe('month');
    expect(result.buckets).toHaveLength(1);
    expect(result.buckets[0]).toEqual({
      key: '2026-12',
      count: 15,
      totalCents: 1500,
      ids: items.map((item) => item.id),
      intensity: 4,
    });
  });

  it('switches to monthly buckets when the day span exceeds 62 days', () => {
    const result = buildPurchaseHeatmap([
      tx(1, '2026-01-01T12:00:00.000Z', 250),
      tx(2, '2026-03-05T12:00:00.000Z', 500),
    ]);

    expect(result.granularity).toBe('month');
    expect(result.buckets).toEqual([
      { key: '2026-01', count: 1, totalCents: 250, ids: [1], intensity: 2 },
      { key: '2026-03', count: 1, totalCents: 500, ids: [2], intensity: 4 },
    ]);
  });
});

describe('matchedPurchaseSpan', () => {
  it('returns null when there are no valid dated transactions', () => {
    expect(matchedPurchaseSpan([])).toBeNull();
    expect(matchedPurchaseSpan([tx(1, '', 100), tx(2, 'not-a-date', 200)])).toBeNull();
  });

  it('returns earliest and latest Europe/Amsterdam calendar days', () => {
    expect(
      matchedPurchaseSpan([
        tx(1, '2026-12-22T12:00:00.000Z', 100),
        tx(2, '2026-11-28T23:30:00.000Z', 200),
        tx(3, '2026-12-05T10:00:00.000Z', 300),
      ]),
    ).toEqual({ firstDay: '2026-11-29', lastDay: '2026-12-22' });
  });

  it('returns the same day for firstDay and lastDay on a single-day span', () => {
    expect(
      matchedPurchaseSpan([
        tx(1, '2026-12-10T18:00:00.000Z', 100),
        tx(2, '2026-12-10T21:00:00.000Z', 200),
      ]),
    ).toEqual({ firstDay: '2026-12-10', lastDay: '2026-12-10' });
  });
});

describe('displayedPeriodRange', () => {
  it('shows the matched span for any active preset when purchases are loaded', () => {
    const span = { firstDay: '2026-11-28', lastDay: '2026-12-22' };
    expect(displayedPeriodRange({ from: ALL_UNINVOICED_FROM, till: '' }, 'all', span)).toEqual({
      from: '2026-11-28',
      till: '2026-12-22',
    });
    expect(displayedPeriodRange({ from: '2026-12-01', till: '' }, 'thisMonth', span)).toEqual({
      from: '2026-11-28',
      till: '2026-12-22',
    });
  });

  it('never exposes 2000-01-01 when all uninvoiced has no matched purchases', () => {
    expect(displayedPeriodRange({ from: ALL_UNINVOICED_FROM, till: '' }, 'all', null)).toEqual({
      from: '',
      till: '',
    });
    expect(
      displayedPeriodRange({ from: ALL_UNINVOICED_FROM, till: '2026-12-10' }, null, null),
    ).toEqual({
      from: '',
      till: '2026-12-10',
    });
  });

  it('shows the preset bounds when empty for bounded presets, and keeps custom dates', () => {
    expect(
      displayedPeriodRange({ from: '2026-11-01', till: '2026-11-30' }, 'lastMonth', null),
    ).toEqual({
      from: '2026-11-01',
      till: '2026-11-30',
    });
    expect(
      displayedPeriodRange(
        { from: '2026-12-01', till: '2026-12-15' },
        null,
        { firstDay: '2026-12-04', lastDay: '2026-12-10' },
      ),
    ).toEqual({
      from: '2026-12-01',
      till: '2026-12-15',
    });
  });
});
