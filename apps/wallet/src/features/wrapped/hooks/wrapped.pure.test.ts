import type { WrappedResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  emptyHeatmap,
  wrappedOrgan,
  wrappedYear,
  wrappedYearBefore,
  wrappedYearWithoutPurchases,
} from '../components/wrapped-fixtures';
import {
  activeDayCount,
  archetypeOf,
  buildDeck,
  busiestDay,
  busiestMonth,
  dateOfDay,
  favouriteHour,
  favouriteWeekday,
  isQuietYear,
  longestRun,
  shareFacts,
  shownOrganRank,
  shownPercentile,
  wrappedDayOf,
  type WrappedCard,
} from './wrapped.pure';

const kinds = (wrapped: WrappedResponse) => buildDeck(wrapped, null).map((card) => card.kind);

function cardOf<Kind extends WrappedCard['kind']>(
  wrapped: WrappedResponse,
  kind: Kind,
  yearBefore: WrappedResponse | null = null,
) {
  return buildDeck(wrapped, yearBefore).find((card): card is Extract<WrappedCard, { kind: Kind }> => card.kind === kind);
}

function heatmapWith(year: number, days: Record<number, number>): number[] {
  return emptyHeatmap(year).map((_, day) => days[day] ?? 0);
}

const euros = (cents: number) => ({ amount: cents, precision: 2, currency: 'EUR' });

function plainYear(overrides: Partial<WrappedResponse> = {}, transactions: Partial<WrappedResponse['transactions']> = {}) {
  const base = wrappedYear({ itemCount: 100, alcoholicItemCount: 50, distinctProducts: 20, organs: [] });
  return {
    ...base,
    ...overrides,
    transactions: { ...base.transactions, transactionCount: 100, daytimeTransactionCount: 10, ...transactions },
  };
}

function monsters(count: number, id = 295): Partial<WrappedResponse> {
  return { topProducts: [{ id, name: 'Monster', count, rank: 1, totalInclVat: euros(100) }] };
}

describe('archetypeOf', () => {
  it.each([
    ['monsterSjaars', plainYear(monsters(51))],
    ['bartender', plainYear({ organs: [wrappedOrgan(1, 'BAC', 0, 3, 60), wrappedOrgan(2, 'I.V.V.', 0, 3, 41)] })],
    ['driver', plainYear({ alcoholicItemCount: 0 })],
    ['explorer', plainYear({ distinctProducts: 76 })],
    ['regular', plainYear({}, { transactionHeatmap: emptyHeatmap(2027).map((_, day) => (day < 101 ? 1 : 0)) })],
    ['daytimer', plainYear({}, { daytimeTransactionCount: 61 })],
    ['purist', plainYear({ alcoholicItemCount: 76 })],
  ])('recognises %s just above its limit', (archetype, wrapped) => {
    expect(archetypeOf(wrapped)).toBe(archetype);
  });

  it.each([
    ['50 Monsters', plainYear(monsters(50))],
    ['another product than Monster', plainYear(monsters(51, 296))],
    ['as many sales rung up as own purchases', plainYear({ organs: [wrappedOrgan(1, 'BAC', 0, 3, 100)] })],
    ['one alcoholic product', plainYear({ alcoholicItemCount: 1 })],
    ['75 different products', plainYear({ distinctProducts: 75 })],
    ['100 active days', plainYear({}, { transactionHeatmap: emptyHeatmap(2027).map((_, day) => (day < 100 ? 1 : 0)) })],
    ['60% in the daytime', plainYear({}, { daytimeTransactionCount: 60 })],
    ['75% alcoholic products', plainYear({ alcoholicItemCount: 75 })],
  ])('stays an all-rounder at the limit: %s', (_, wrapped) => {
    expect(archetypeOf(wrapped)).toBe('allRounder');
  });

  it('takes the first rule that fits, from top to bottom', () => {
    const everything = plainYear(
      { ...monsters(51), organs: [wrappedOrgan(1, 'BAC', 0, 3, 101)], alcoholicItemCount: 0, distinctProducts: 76 },
      { transactionHeatmap: emptyHeatmap(2027).map(() => 1), daytimeTransactionCount: 100 },
    );
    const withoutMonsters = { ...everything, topProducts: [] };
    const withoutSales = { ...withoutMonsters, organs: [] };
    const withAlcohol = { ...withoutSales, alcoholicItemCount: 100 };
    const withFewProducts = { ...withAlcohol, distinctProducts: 4 };
    const withFewDays = {
      ...withFewProducts,
      transactions: { ...withFewProducts.transactions, transactionHeatmap: emptyHeatmap(2027) },
    };
    const inTheEvening = { ...withFewDays, transactions: { ...withFewDays.transactions, daytimeTransactionCount: 0 } };
    expect(
      [everything, withoutMonsters, withoutSales, withAlcohol, withFewProducts, withFewDays, inTheEvening].map(archetypeOf),
    ).toEqual(['monsterSjaars', 'bartender', 'driver', 'explorer', 'regular', 'daytimer', 'purist']);
  });
});

describe('days, weeks and hours', () => {
  it('counts 366 days in a leap year and keeps 31 December last', () => {
    expect(emptyHeatmap(2028)).toHaveLength(366);
    expect(dateOfDay(2028, 59).toISOString()).toBe('2028-02-29T00:00:00.000Z');
    expect(dateOfDay(2028, 365).toISOString()).toBe('2028-12-31T00:00:00.000Z');
    expect(busiestMonth(heatmapWith(2028, { 59: 1 }), 2028)).toBe(1);
    expect(busiestMonth(heatmapWith(2027, { 59: 1 }), 2027)).toBe(2);
  });

  it('gives ties to the earliest day, month and weekday, with Monday first', () => {
    const friday = 0;
    const monday = 3;
    expect(dateOfDay(2027, friday).getUTCDay()).toBe(5);
    const heatmap = heatmapWith(2027, { [friday]: 2, [monday]: 2, 40: 4 });
    expect(busiestDay(heatmapWith(2027, { 10: 3, 200: 3 }))).toBe(10);
    expect(busiestMonth(heatmap, 2027)).toBe(0);
    expect(favouriteWeekday(heatmapWith(2027, { [friday]: 2, [monday]: 2 }), 2027)).toBe(0);
  });

  it('starts the hours at 06:00, so a tie between 05:00 and 06:00 goes to 06:00', () => {
    const hours = Array.from({ length: 24 }, () => 0);
    hours[5] = 4;
    hours[6] = 4;
    expect(favouriteHour(hours)).toBe(6);
    hours[2] = 5;
    expect(favouriteHour(hours)).toBe(2);
  });

  it('finds the longest run and the active days', () => {
    const heatmap = heatmapWith(2027, { 1: 1, 2: 4, 4: 1, 5: 1, 6: 1, 364: 1 });
    expect(longestRun(heatmap)).toBe(3);
    expect(activeDayCount(heatmap)).toBe(6);
  });

  it('puts a round before 06:00 in Amsterdam on the day before, in winter, summer and when the clock changes', () => {
    const day = (iso: string) => wrappedDayOf(iso).toISOString().slice(0, 10);
    expect(day('2027-01-15T04:59:00Z')).toBe('2027-01-14');
    expect(day('2027-01-15T05:00:00Z')).toBe('2027-01-15');
    expect(day('2027-07-15T03:59:00Z')).toBe('2027-07-14');
    expect(day('2027-07-15T04:00:00Z')).toBe('2027-07-15');
    expect(day('2027-03-28T03:59:00Z')).toBe('2027-03-27');
    expect(day('2027-03-28T04:00:00Z')).toBe('2027-03-28');
    expect(day('2027-10-31T04:59:00Z')).toBe('2027-10-30');
    expect(day('2027-03-01T01:00:00Z')).toBe('2027-02-28');
  });
});

describe('percentiles and ranks', () => {
  it('shows a percentile only in the top half, with one decimal and never as 0%', () => {
    expect(shownPercentile(50)).toBe(50);
    expect(shownPercentile(50.1)).toBeNull();
    expect(shownPercentile(8.42)).toBe(8.4);
    expect(shownPercentile(0.03)).toBe(0.1);
  });

  it('shows an organ rank for the first three or the top half, and never for the last place', () => {
    expect(shownOrganRank(0, 3)).toEqual({ place: 1, sellers: 3 });
    expect(shownOrganRank(2, 4)).toEqual({ place: 3, sellers: 4 });
    expect(shownOrganRank(2, 3)).toBeNull();
    expect(shownOrganRank(0, 1)).toBeNull();
    expect(shownOrganRank(4, 10)).toEqual({ place: 5, sellers: 10 });
    expect(shownOrganRank(5, 10)).toBeNull();
  });
});

describe('buildDeck', () => {
  it('shows every card in order for a full year', () => {
    expect(kinds(wrappedYear({ organs: [wrappedOrgan(1, 'BAC', 0, 3, 5)] }))).toEqual([
      'welcome',
      'purchases',
      'year',
      'rhythm',
      'streak',
      'favouriteProduct',
      'topProducts',
      'totalSpent',
      'spending',
      'biggestRound',
      'topUpsAndFines',
      'organ',
      'archetype',
      'summary',
    ]);
  });

  it('leaves out everything about buying for someone who only served', () => {
    const wrapped = wrappedYearWithoutPurchases({ organs: [wrappedOrgan(1, 'BAC', 0, 3, 5)] });
    expect(kinds(wrapped)).toEqual(['welcome', 'organ', 'archetype', 'summary']);
    expect(isQuietYear(wrapped)).toBe(false);
    expect(isQuietYear(wrappedYearWithoutPurchases())).toBe(true);
  });

  it('leaves out a comparison with a year without purchases', () => {
    const base = wrappedYear();
    const wrapped = {
      ...base,
      previousTotalSpent: euros(0),
      transactions: { ...base.transactions, previousTransactionCount: 0 },
    };
    expect(cardOf(wrapped, 'purchases')?.comparison).toBeNull();
    expect(cardOf(wrapped, 'totalSpent')?.comparison).toBeNull();
    expect(cardOf(base, 'purchases')?.comparison).toEqual({ year: 2026, difference: 23 });
  });

  it('never shows a zero: free products, a single product, a small round, one kind of top-up or fine', () => {
    const wrapped = wrappedYear({
      totalSpent: euros(0),
      borrelSpent: euros(0),
      topProducts: wrappedYear().topProducts.slice(0, 1),
      biggestRound: { items: 1, totalInclVat: euros(100), date: '2027-05-13T20:00:00Z' },
      topUps: { count: 0, total: euros(0) },
    });
    expect(kinds(wrapped)).not.toEqual(expect.arrayContaining(['totalSpent']));
    expect(kinds(wrapped)).not.toEqual(expect.arrayContaining(['spending']));
    expect(kinds(wrapped)).not.toEqual(expect.arrayContaining(['topProducts']));
    expect(kinds(wrapped)).not.toEqual(expect.arrayContaining(['biggestRound']));
    expect(cardOf(wrapped, 'topUpsAndFines')).toMatchObject({ topUps: null, fines: { count: 1, cents: 500 } });
    expect(cardOf(wrappedYear({ borrelSpent: euros(0) }), 'spending')?.barCents).toBeNull();
    expect(kinds(wrappedYear({ topUps: { count: 0, total: euros(0) }, fines: { count: 0, total: euros(0) } }))).not.toContain(
      'topUpsAndFines',
    );
  });

  it('leaves out a longest run of one day and a product rank after the third place', () => {
    const base = wrappedYear();
    const wrapped = {
      ...base,
      topProducts: base.topProducts.map((product) => ({ ...product, rank: 4 })),
      transactions: { ...base.transactions, transactionHeatmap: heatmapWith(2027, { 3: 1, 9: 1 }) },
    };
    expect(cardOf(wrapped, 'streak')).toMatchObject({ longestRun: null, activeDays: 2 });
    expect(cardOf(wrapped, 'favouriteProduct')?.place).toBeNull();
  });

  it('sorts organs by shown rank, then most sales, then name', () => {
    const wrapped = wrappedYear({
      organs: [
        wrappedOrgan(1, 'Zuil', 0, 1, 10),
        wrappedOrgan(2, 'Alfa', 0, 1, 10),
        wrappedOrgan(3, 'Meest', 9, 10, 500),
        wrappedOrgan(4, 'Tweede', 1, 9, 3),
        wrappedOrgan(5, 'Eerste', 0, 9, 2),
      ],
    });
    const names = buildDeck(wrapped, null).flatMap((card) => (card.kind === 'organ' ? [card.name] : []));
    expect(names).toEqual(['Eerste', 'Tweede', 'Meest', 'Alfa', 'Zuil']);
  });
});

describe('comparing with the year before', () => {
  const wrapped = wrappedYear({ organs: [wrappedOrgan(7, 'BAC', 0, 12, 214), wrappedOrgan(9, 'I.V.V.', 0, 1, 18)] });
  const before = wrappedYearBefore();

  it('compares every statistic that has a Wrapped of the year before', () => {
    expect(cardOf(wrapped, 'purchases', before)?.comparison).toEqual({ year: 2026, difference: 23 });
    expect(cardOf(wrapped, 'year', before)?.before).toEqual({ year: 2026, value: { day: 161, count: 7 } });
    expect(cardOf(wrapped, 'rhythm', before)?.before).toEqual({ year: 2026, value: { weekday: 2, hour: 16 } });
    expect(cardOf(wrapped, 'favouriteProduct', before)).toMatchObject({
      comparison: { year: 2026, difference: 71 },
      otherFavouriteBefore: { year: 2026, value: 'Coca-Cola Zero' },
    });
    expect(cardOf(wrapped, 'topProducts', before)?.comparison).toEqual({ year: 2026, difference: 40 });
    expect(cardOf(wrapped, 'totalSpent', before)?.comparison).toEqual({ year: 2026, difference: 4425 });
    expect(cardOf(wrapped, 'spending', before)?.comparison).toEqual({ year: 2026, difference: 4620 });
    expect(cardOf(wrapped, 'biggestRound', before)?.comparison).toEqual({ year: 2026, difference: 4 });
    expect(cardOf(wrapped, 'topUpsAndFines', before)).toMatchObject({
      topUps: { comparison: { year: 2026, difference: 2 } },
      fines: { comparison: { year: 2026, difference: 1 } },
    });
    expect(cardOf(wrapped, 'organ', before)?.comparison).toEqual({ year: 2026, difference: 114 });
    expect(cardOf(wrapped, 'archetype', before)?.before).toEqual({ year: 2026, value: 'explorer' });
  });

  it('compares the longest run, or the active days when no run is shown', () => {
    const withDays = (year: number, days: Record<number, number>) => {
      const base = wrappedYear({ year });
      return { ...base, transactions: { ...base.transactions, transactionHeatmap: heatmapWith(year, days) } };
    };
    const twoInARow = withDays(2026, { 1: 1, 2: 1, 9: 1 });
    expect(cardOf(withDays(2027, { 1: 1, 2: 1, 3: 1 }), 'streak', twoInARow)?.comparison?.difference).toBe(1);
    expect(cardOf(withDays(2027, { 1: 1, 5: 1 }), 'streak', twoInARow)).toMatchObject({
      longestRun: null,
      comparison: { difference: -1 },
    });
  });

  it('says nothing about an organ or a product that was not there the year before', () => {
    const organs = buildDeck(wrapped, before).flatMap((card) => (card.kind === 'organ' ? [card.comparison] : []));
    expect(organs).toEqual([{ year: 2026, difference: 114 }, null]);
    const other = wrappedYearBefore({ topProducts: before.topProducts.slice(0, 1) });
    expect(cardOf(wrapped, 'favouriteProduct', other)?.comparison).toBeNull();
    const same = wrappedYearBefore({ topProducts: before.topProducts.slice(1) });
    expect(cardOf(wrapped, 'favouriteProduct', same)?.otherFavouriteBefore).toBeNull();
  });

  it.each([
    ['none was made', null],
    ['it is of an older year', wrappedYearBefore({ year: 2025 })],
    [
      'it is from before these statistics were stored',
      wrappedYearBefore({ transactions: { ...before.transactions, hourHistogram: [] } }),
    ],
  ])('keeps only purchases and spending when %s', (_, yearBefore) => {
    const cards = buildDeck(wrapped, yearBefore);
    const compared = cards.flatMap((card) => ('comparison' in card && card.comparison ? [card.kind] : []));
    expect(compared).toEqual(['purchases', 'totalSpent']);
    expect(cards.flatMap((card) => ('before' in card && card.before ? [card.kind] : []))).toEqual([]);
  });

  it('gives no day, rhythm or archetype for a year without activity', () => {
    const quiet = wrappedYearWithoutPurchases({ year: 2026 });
    const cards = buildDeck(wrapped, quiet);
    expect(cards.flatMap((card) => ('before' in card && card.before ? [card.kind] : []))).toEqual([]);
    expect(cardOf(wrapped, 'streak', quiet)?.comparison).toBeNull();
  });
});

describe('shareFacts', () => {
  it('shares only the agreed facts, without top-ups and fines', () => {
    expect(shareFacts(wrappedYear(), 'Anna')).toEqual({
      year: 2027,
      firstName: 'Anna',
      archetype: 'allRounder',
      totalSpentCents: 31240,
      favouriteProduct: 'Hertog Jan',
      favouriteWeekday: 3,
      transactionCount: 153,
    });
  });

  it('leaves out facts that are zero for someone who only served', () => {
    const wrapped = wrappedYearWithoutPurchases({ organs: [wrappedOrgan(1, 'BAC', 0, 3, 5)] });
    expect(shareFacts(wrapped, 'Bram')).toEqual({
      year: 2027,
      firstName: 'Bram',
      archetype: 'bartender',
      totalSpentCents: null,
      favouriteProduct: null,
      favouriteWeekday: null,
      transactionCount: null,
    });
  });
});
