import { productImageUrl, type WrappedProductResponse, type WrappedResponse } from '@sudosos/api';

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

export type Archetype =
  | 'monsterSjaars'
  | 'bartender'
  | 'driver'
  | 'explorer'
  | 'regular'
  | 'daytimer'
  | 'purist'
  | 'allRounder';

export interface Comparison {
  year: number;
  difference: number;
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
}

export interface RhythmCard {
  kind: 'rhythm';
  weekday: number;
  hour: number;
  hours: readonly number[];
}

export interface StreakCard {
  kind: 'streak';
  activeDays: number;
  longestRun: number | null;
  busiestMonth: number;
}

export interface FavouriteProductCard {
  kind: 'favouriteProduct';
  product: WrappedProduct;
  place: number | null;
}

export interface TopProductsCard {
  kind: 'topProducts';
  products: readonly WrappedProduct[];
  itemCount: number;
  distinctProducts: number;
}

export interface SpendingCard {
  kind: 'spending';
  cents: number;
  comparison: Comparison | null;
  categories: readonly WrappedCategory[];
  barCents: number | null;
  topPercent: number | null;
}

export interface BiggestRoundCard {
  kind: 'biggestRound';
  items: number;
  cents: number;
  day: Date;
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
}

export interface ArchetypeCard {
  kind: 'archetype';
  archetype: Archetype;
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

function compare(year: number, current: number, previous: number): Comparison | null {
  return previous === 0 ? null : { year: year - 1, difference: current - previous };
}

function toCountAndTotal({ count, total }: WrappedResponse['topUps']): CountAndTotal | null {
  return count > 0 ? { count, cents: total.amount } : null;
}

function activityCards({ year, transactions }: WrappedResponse): WrappedCard[] {
  const { transactionCount, transactionHeatmap: heatmap, hourHistogram: hours } = transactions;
  if (transactionCount === 0) return [];
  const run = longestRun(heatmap);
  return [
    {
      kind: 'purchases',
      count: transactionCount,
      comparison: compare(year, transactionCount, transactions.previousTransactionCount),
      topPercent: shownPercentile(transactions.transactionPercentile),
    },
    { kind: 'year', year, heatmap, busiestDay: busiestDay(heatmap) },
    { kind: 'rhythm', weekday: favouriteWeekday(heatmap, year), hour: favouriteHour(hours), hours },
    {
      kind: 'streak',
      activeDays: activeDayCount(heatmap),
      longestRun: run > 1 ? run : null,
      busiestMonth: busiestMonth(heatmap, year),
    },
  ];
}

function productCards({ topProducts, itemCount, distinctProducts }: WrappedResponse): WrappedCard[] {
  const favourite = topProducts[0];
  if (!favourite) return [];
  const cards: WrappedCard[] = [
    {
      kind: 'favouriteProduct',
      product: toProduct(favourite),
      place: favourite.rank <= SHOWN_PLACES ? favourite.rank : null,
    },
  ];
  if (topProducts.length > 1) {
    cards.push({ kind: 'topProducts', products: topProducts.map(toProduct), itemCount, distinctProducts });
  }
  return cards;
}

function moneyCards(wrapped: WrappedResponse): WrappedCard[] {
  const { year, totalSpent, previousTotalSpent, borrelSpent, categories, spentPercentile, biggestRound } = wrapped;
  const cards: WrappedCard[] = [];
  if (totalSpent.amount > 0) {
    cards.push({
      kind: 'spending',
      cents: totalSpent.amount,
      comparison: compare(year, totalSpent.amount, previousTotalSpent.amount),
      categories: categories
        .filter((category) => category.totalInclVat.amount > 0)
        .slice(0, SHOWN_CATEGORIES)
        .map(({ id, name, totalInclVat }) => ({ id, name, cents: totalInclVat.amount })),
      barCents: borrelSpent.amount > 0 ? borrelSpent.amount : null,
      topPercent: shownPercentile(spentPercentile),
    });
  }
  if (biggestRound && biggestRound.items > 1) {
    cards.push({
      kind: 'biggestRound',
      items: biggestRound.items,
      cents: biggestRound.totalInclVat.amount,
      day: wrappedDayOf(biggestRound.date),
    });
  }
  const topUps = toCountAndTotal(wrapped.topUps);
  const fines = toCountAndTotal(wrapped.fines);
  if (topUps || fines) cards.push({ kind: 'topUpsAndFines', topUps, fines });
  return cards;
}

function organCards({ organs }: WrappedResponse): OrganCard[] {
  return organs
    .map((organ): OrganCard => ({
      kind: 'organ',
      organId: organ.organId,
      name: `${organ.organ.firstName} ${organ.organ.lastName}`.trim(),
      sales: organ.transactionsCreated,
      turnoverCents: organ.turnoverCreated.amount,
      customers: organ.customersServed,
      rank: shownOrganRank(organ.ordinalTransactionCreated, organ.sellerCount),
    }))
    .sort(
      (a, b) =>
        (a.rank?.place ?? Number.POSITIVE_INFINITY) - (b.rank?.place ?? Number.POSITIVE_INFINITY) ||
        b.sales - a.sales ||
        a.name.localeCompare(b.name),
    );
}

export function buildDeck(wrapped: WrappedResponse): WrappedCard[] {
  return [
    { kind: 'welcome', year: wrapped.year },
    ...activityCards(wrapped),
    ...productCards(wrapped),
    ...moneyCards(wrapped),
    ...organCards(wrapped),
    { kind: 'archetype', archetype: archetypeOf(wrapped) },
    { kind: 'summary', syncedTo: wrapped.syncedTo },
  ];
}
