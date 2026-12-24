import { productImageUrl, type WrappedProductResponse, type WrappedResponse } from '@sudosos/api';
import type { Archetype } from '../../../components/wrapped/wrapped-art';

const MONSTER_PRODUCT_ID = 295;
const MONSTER_LIMIT = 50;
const EXPLORER_LIMIT = 75;
const REGULAR_LIMIT = 100;
const DAYTIME_LIMIT_PERCENT = 60;
const ALCOHOL_LIMIT_PERCENT = 75;
const WRAPPED_DAY_START_HOUR = 6;
const HOURS_PER_DAY = 24;
const SHOWN_PLACES = 3;
const SHOWN_CATEGORIES = 4;

export interface Comparison {
  year: number;
  difference: number;
}

export interface YearBefore<T> {
  year: number;
  value: T;
}

export interface WrappedProduct {
  id: number;
  name: string;
  image: string | null;
  count: number;
}

export interface WrappedCategory {
  id: number;
  name: string;
  cents: number;
}

export interface CountAndTotal {
  count: number;
  cents: number;
  comparison: Comparison | null;
}

export interface WelcomeCard {
  kind: 'welcome';
  year: number;
}

export interface PurchasesCard {
  kind: 'purchases';
  count: number;
  comparison: Comparison | null;
  topPercent: number | null;
}

export interface YearCard {
  kind: 'year';
  year: number;
  heatmap: readonly number[];
  busiestDay: number;
  before: YearBefore<{ day: number; count: number }> | null;
}

export interface RhythmCard {
  kind: 'rhythm';
  weekday: number;
  hour: number;
  hours: readonly number[];
  before: YearBefore<{ weekday: number; hour: number }> | null;
}

export interface StreakCard {
  kind: 'streak';
  activeDays: number;
  longestRun: number | null;
  busiestMonth: number;
  comparison: Comparison | null;
}

export interface FavouriteProductCard {
  kind: 'favouriteProduct';
  product: WrappedProduct;
  place: number | null;
  comparison: Comparison | null;
  otherFavouriteBefore: YearBefore<string> | null;
}

export interface TopProductsCard {
  kind: 'topProducts';
  products: readonly WrappedProduct[];
  itemCount: number;
  distinctProducts: number;
  comparison: Comparison | null;
}

export interface TotalSpentCard {
  kind: 'totalSpent';
  year: number;
  cents: number;
  comparison: Comparison | null;
  topPercent: number | null;
}

export interface SpendingCard {
  kind: 'spending';
  totalCents: number;
  categories: readonly WrappedCategory[];
  barCents: number | null;
  comparison: Comparison | null;
}

export interface BiggestRoundCard {
  kind: 'biggestRound';
  items: number;
  cents: number;
  day: Date;
  comparison: Comparison | null;
}

export interface TopUpsAndFinesCard {
  kind: 'topUpsAndFines';
  topUps: CountAndTotal | null;
  fines: CountAndTotal | null;
}

export interface OrganCard {
  kind: 'organ';
  organId: number;
  name: string;
  sales: number;
  turnoverCents: number;
  customers: number;
  rank: { place: number; sellers: number } | null;
  comparison: Comparison | null;
}

export interface ArchetypeCard {
  kind: 'archetype';
  archetype: Archetype;
  before: YearBefore<Archetype> | null;
}

export interface SummaryCard {
  kind: 'summary';
  syncedTo: string;
}

export type WrappedCard =
  | WelcomeCard
  | PurchasesCard
  | YearCard
  | RhythmCard
  | StreakCard
  | FavouriteProductCard
  | TopProductsCard
  | TotalSpentCard
  | SpendingCard
  | BiggestRoundCard
  | TopUpsAndFinesCard
  | OrganCard
  | ArchetypeCard
  | SummaryCard;

export interface ShareFacts {
  year: number;
  firstName: string;
  archetype: Archetype;
  totalSpentCents: number | null;
  favouriteProduct: string | null;
  favouriteWeekday: number | null;
  transactionCount: number | null;
}

export function dateOfDay(year: number, day: number): Date {
  return new Date(Date.UTC(year, 0, 1 + day));
}

function mondayFirstWeekday(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

function indexOfHighest(values: readonly number[]): number {
  return values.reduce((best, value, index) => (value > values[best]! ? index : best), 0);
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function busiestDay(heatmap: readonly number[]): number {
  return indexOfHighest(heatmap);
}

export function busiestMonth(heatmap: readonly number[], year: number): number {
  const months = Array.from({ length: 12 }, () => 0);
  heatmap.forEach((count, day) => {
    months[dateOfDay(year, day).getUTCMonth()]! += count;
  });
  return indexOfHighest(months);
}

export function favouriteWeekday(heatmap: readonly number[], year: number): number {
  const weekdays = Array.from({ length: 7 }, () => 0);
  heatmap.forEach((count, day) => {
    weekdays[mondayFirstWeekday(dateOfDay(year, day))]! += count;
  });
  return indexOfHighest(weekdays);
}

export function favouriteHour(hours: readonly number[]): number {
  const fromDayStart = [...hours.slice(WRAPPED_DAY_START_HOUR), ...hours.slice(0, WRAPPED_DAY_START_HOUR)];
  return (indexOfHighest(fromDayStart) + WRAPPED_DAY_START_HOUR) % HOURS_PER_DAY;
}

export function activeDayCount(heatmap: readonly number[]): number {
  return heatmap.filter((count) => count > 0).length;
}

export function longestRun(heatmap: readonly number[]): number {
  let longest = 0;
  let run = 0;
  for (const count of heatmap) {
    run = count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest;
}

const amsterdamClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  hourCycle: 'h23',
});

export function wrappedDayOf(iso: string): Date {
  const parts = new Map(amsterdamClock.formatToParts(new Date(iso)).map((part) => [part.type, Number(part.value)]));
  const dayOffset = parts.get('hour')! < WRAPPED_DAY_START_HOUR ? 1 : 0;
  return new Date(Date.UTC(parts.get('year')!, parts.get('month')! - 1, parts.get('day')! - dayOffset));
}

export function shownPercentile(percentile: number): number | null {
  if (percentile > 50) return null;
  return Math.max(0.1, Math.round(percentile * 10) / 10);
}

export function shownOrganRank(ordinal: number, sellers: number): OrganCard['rank'] {
  const place = ordinal + 1;
  if (place >= sellers) return null;
  return place <= SHOWN_PLACES || place * 2 <= sellers ? { place, sellers } : null;
}

export function archetypeOf(wrapped: WrappedResponse): Archetype {
  const { transactions, organs, topProducts, itemCount, alcoholicItemCount, distinctProducts } = wrapped;
  const purchases = transactions.transactionCount;
  if (topProducts.some((product) => product.id === MONSTER_PRODUCT_ID && product.count > MONSTER_LIMIT)) {
    return 'monsterSjaars';
  }
  if (sum(organs.map((organ) => organ.transactionsCreated)) > purchases) return 'bartender';
  if (alcoholicItemCount === 0) return 'driver';
  if (distinctProducts > EXPLORER_LIMIT) return 'explorer';
  if (activeDayCount(transactions.transactionHeatmap) > REGULAR_LIMIT) return 'regular';
  if (transactions.daytimeTransactionCount * 100 > purchases * DAYTIME_LIMIT_PERCENT) return 'daytimer';
  if (alcoholicItemCount * 100 > itemCount * ALCOHOL_LIMIT_PERCENT) return 'purist';
  return 'allRounder';
}

export function isQuietYear(wrapped: WrappedResponse): boolean {
  return wrapped.transactions.transactionCount === 0 && wrapped.organs.length === 0;
}

export function shareFacts(wrapped: WrappedResponse, firstName: string): ShareFacts {
  const { year, transactions, topProducts, totalSpent } = wrapped;
  const bought = transactions.transactionCount > 0;
  return {
    year,
    firstName,
    archetype: archetypeOf(wrapped),
    totalSpentCents: totalSpent.amount > 0 ? totalSpent.amount : null,
    favouriteProduct: topProducts[0]?.name ?? null,
    favouriteWeekday: bought ? favouriteWeekday(transactions.transactionHeatmap, year) : null,
    transactionCount: bought ? transactions.transactionCount : null,
  };
}

function toProduct({ id, name, image, count }: WrappedProductResponse): WrappedProduct {
  return { id, name, image: productImageUrl(image), count };
}

function compare(year: number, current: number, before: number): Comparison {
  return { year: year - 1, difference: current - before };
}

function compareUnlessZero(year: number, current: number, before: number): Comparison | null {
  return before === 0 ? null : compare(year, current, before);
}

export function usableYearBefore(wrapped: WrappedResponse, before: WrappedResponse | null): WrappedResponse | null {
  const hasStatistics = before !== null && before.transactions.hourHistogram.length === HOURS_PER_DAY;
  return hasStatistics && before.year === wrapped.year - 1 ? before : null;
}

function activityCards({ year, transactions }: WrappedResponse, before: WrappedResponse | null): WrappedCard[] {
  const { transactionCount, transactionHeatmap: heatmap, hourHistogram: hours } = transactions;
  if (transactionCount === 0) return [];
  const active = before && before.transactions.transactionCount > 0 ? before : null;
  const heatmapBefore = active?.transactions.transactionHeatmap;
  const run = longestRun(heatmap);
  const activeDays = activeDayCount(heatmap);
  return [
    {
      kind: 'purchases',
      count: transactionCount,
      comparison: compareUnlessZero(year, transactionCount, transactions.previousTransactionCount),
      topPercent: shownPercentile(transactions.transactionPercentile),
    },
    {
      kind: 'year',
      year,
      heatmap,
      busiestDay: busiestDay(heatmap),
      before: active && {
        year: active.year,
        value: {
          day: busiestDay(active.transactions.transactionHeatmap),
          count: Math.max(...active.transactions.transactionHeatmap),
        },
      },
    },
    {
      kind: 'rhythm',
      weekday: favouriteWeekday(heatmap, year),
      hour: favouriteHour(hours),
      hours,
      before: active && {
        year: active.year,
        value: {
          weekday: favouriteWeekday(active.transactions.transactionHeatmap, active.year),
          hour: favouriteHour(active.transactions.hourHistogram),
        },
      },
    },
    {
      kind: 'streak',
      activeDays,
      longestRun: run > 1 ? run : null,
      busiestMonth: busiestMonth(heatmap, year),
      comparison: heatmapBefore
        ? run > 1
          ? compare(year, run, longestRun(heatmapBefore))
          : compare(year, activeDays, activeDayCount(heatmapBefore))
        : null,
    },
  ];
}

function productCards(
  { year, topProducts, itemCount, distinctProducts }: WrappedResponse,
  before: WrappedResponse | null,
): WrappedCard[] {
  const favourite = topProducts[0];
  if (!favourite) return [];
  const sameProductBefore = before?.topProducts.find((product) => product.id === favourite.id);
  const favouriteBefore = before?.topProducts[0];
  const cards: WrappedCard[] = [
    {
      kind: 'favouriteProduct',
      product: toProduct(favourite),
      place: favourite.rank <= SHOWN_PLACES ? favourite.rank : null,
      comparison: sameProductBefore ? compare(year, favourite.count, sameProductBefore.count) : null,
      otherFavouriteBefore:
        favouriteBefore && favouriteBefore.id !== favourite.id ? { year: year - 1, value: favouriteBefore.name } : null,
    },
  ];
  if (topProducts.length > 1) {
    cards.push({
      kind: 'topProducts',
      products: topProducts.map(toProduct),
      itemCount,
      distinctProducts,
      comparison: compareUnlessZero(year, itemCount, before?.itemCount ?? 0),
    });
  }
  return cards;
}

function spendingCards(wrapped: WrappedResponse, before: WrappedResponse | null): WrappedCard[] {
  const { year, totalSpent, previousTotalSpent, borrelSpent, spentPercentile } = wrapped;
  if (totalSpent.amount === 0) return [];
  const categories = wrapped.categories
    .filter((category) => category.totalInclVat.amount > 0)
    .map(({ id, name, totalInclVat }) => ({ id, name, cents: totalInclVat.amount }));
  const cards: WrappedCard[] = [
    {
      kind: 'totalSpent',
      year,
      cents: totalSpent.amount,
      comparison: compareUnlessZero(year, totalSpent.amount, previousTotalSpent.amount),
      topPercent: shownPercentile(spentPercentile),
    },
  ];
  const largest = categories[0];
  if (largest) {
    const largestBefore = before?.categories.find((category) => category.id === largest.id);
    cards.push({
      kind: 'spending',
      totalCents: totalSpent.amount,
      categories: categories.slice(0, SHOWN_CATEGORIES),
      barCents: borrelSpent.amount > 0 ? borrelSpent.amount : null,
      comparison: compareUnlessZero(year, largest.cents, largestBefore?.totalInclVat.amount ?? 0),
    });
  }
  return cards;
}

function countAndTotal(
  year: number,
  { count, total }: WrappedResponse['topUps'],
  before: WrappedResponse['topUps'] | undefined,
): CountAndTotal | null {
  if (count === 0) return null;
  return { count, cents: total.amount, comparison: before ? compare(year, count, before.count) : null };
}

function roundAndTransferCards(wrapped: WrappedResponse, before: WrappedResponse | null): WrappedCard[] {
  const { year, biggestRound } = wrapped;
  const cards: WrappedCard[] = [];
  if (biggestRound && biggestRound.items > 1) {
    cards.push({
      kind: 'biggestRound',
      items: biggestRound.items,
      cents: biggestRound.totalInclVat.amount,
      day: wrappedDayOf(biggestRound.date),
      comparison: compareUnlessZero(year, biggestRound.items, before?.biggestRound?.items ?? 0),
    });
  }
  const topUps = countAndTotal(year, wrapped.topUps, before?.topUps);
  const fines = countAndTotal(year, wrapped.fines, before?.fines);
  if (topUps || fines) cards.push({ kind: 'topUpsAndFines', topUps, fines });
  return cards;
}

function organCards({ year, organs }: WrappedResponse, before: WrappedResponse | null): OrganCard[] {
  return organs
    .map((organ): OrganCard => {
      const organBefore = before?.organs.find(({ organId }) => organId === organ.organId);
      return {
        kind: 'organ',
        organId: organ.organId,
        name: `${organ.organ.firstName} ${organ.organ.lastName}`.trim(),
        sales: organ.transactionsCreated,
        turnoverCents: organ.turnoverCreated.amount,
        customers: organ.customersServed,
        rank: shownOrganRank(organ.ordinalTransactionCreated, organ.sellerCount),
        comparison: organBefore ? compare(year, organ.transactionsCreated, organBefore.transactionsCreated) : null,
      };
    })
    .sort(
      (a, b) =>
        (a.rank?.place ?? Number.POSITIVE_INFINITY) - (b.rank?.place ?? Number.POSITIVE_INFINITY) ||
        b.sales - a.sales ||
        a.name.localeCompare(b.name),
    );
}

export function buildDeck(wrapped: WrappedResponse, yearBefore: WrappedResponse | null): WrappedCard[] {
  const before = usableYearBefore(wrapped, yearBefore);
  return [
    { kind: 'welcome', year: wrapped.year },
    ...activityCards(wrapped, before),
    ...productCards(wrapped, before),
    ...spendingCards(wrapped, before),
    ...roundAndTransferCards(wrapped, before),
    ...organCards(wrapped, before),
    {
      kind: 'archetype',
      archetype: archetypeOf(wrapped),
      before: before && !isQuietYear(before) ? { year: before.year, value: archetypeOf(before) } : null,
    },
    { kind: 'summary', syncedTo: wrapped.syncedTo },
  ];
}
