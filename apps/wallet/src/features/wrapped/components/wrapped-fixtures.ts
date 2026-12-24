import type { WrappedResponse } from '@sudosos/api';

const euros = (amount: number) => ({ amount: Math.round(amount * 100), precision: 2, currency: 'EUR' });

function daysInYear(year: number): number {
  return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
}

export function emptyHeatmap(year: number): number[] {
  return Array.from({ length: daysInYear(year) }, () => 0);
}

const THURSDAY = 4;
const WEDNESDAY = 3;

function studentYear(year: number, favourite = THURSDAY): number[] {
  return emptyHeatmap(year).map((_, day) => {
    const date = new Date(Date.UTC(year, 0, 1 + day));
    const month = date.getUTCMonth();
    const weekday = date.getUTCDay();
    if (month === 6 || month === 7 || weekday === 0 || weekday === 6) return 0;
    const noise = (day * 7919) % 101;
    if (weekday === favourite) return noise % 5 === 0 ? 0 : 1 + (noise % 4);
    return noise % 3 === 0 ? 1 : 0;
  });
}

const product = (id: number, name: string, count: number, price: number, rank: number) => ({
  id,
  name,
  count,
  rank,
  totalInclVat: euros(count * price),
});

export function wrappedYear(overrides: Partial<WrappedResponse> = {}): WrappedResponse {
  const heatmap = studentYear(2027);
  heatmap[133] = 9;
  const transactionCount = heatmap.reduce((total, count) => total + count, 0);
  return {
    userId: 1,
    year: 2027,
    transactions: {
      transactionCount,
      previousTransactionCount: transactionCount - 23,
      transactionPercentile: 8.42,
      transactionMaxAmount: 9,
      transactionHeatmap: heatmap,
      hourHistogram: [9, 4, 2, 0, 0, 0, 0, 0, 1, 3, 6, 5, 14, 8, 6, 7, 21, 34, 18, 9, 16, 22, 19, 13],
      daytimeTransactionCount: 47,
    },
    totalSpent: euros(312.4),
    previousTotalSpent: euros(268.15),
    borrelSpent: euros(204.6),
    spentPercentile: 12.31,
    itemCount: 341,
    alcoholicItemCount: 210,
    distinctProducts: 38,
    topProducts: [
      product(12, 'Hertog Jan', 142, 0.95, 2),
      product(31, 'Coca-Cola Zero', 61, 0.8, 41),
      product(44, 'Snickers', 37, 0.9, 12),
      product(58, 'Grolsch Radler 0.0', 22, 1.1, 8),
      product(63, 'Tosti ham-kaas', 14, 1.5, 77),
    ],
    categories: [
      { id: 1, name: 'Alcoholic', totalInclVat: euros(186.2) },
      { id: 2, name: 'Non-alcoholic', totalInclVat: euros(68.4) },
      { id: 3, name: 'Food', totalInclVat: euros(49.3) },
      { id: 4, name: 'Other', totalInclVat: euros(5.5) },
      { id: 5, name: 'Merchandise', totalInclVat: euros(3) },
    ],
    biggestRound: { items: 24, totalInclVat: euros(22.8), date: '2027-05-13T23:40:00.000Z' },
    topUps: { count: 11, total: euros(330) },
    fines: { count: 1, total: euros(5) },
    organs: [],
    syncedFrom: '2026-12-31T23:00:00.000Z',
    syncedTo: '2027-12-18T00:45:00.000Z',
    ...overrides,
  };
}

export function wrappedOrgan(
  organId: number,
  name: string,
  ordinal: number,
  sellerCount: number,
  sales: number,
): WrappedResponse['organs'][number] {
  return {
    organId,
    organ: { id: organId, firstName: name, lastName: '' },
    ordinalTransactionCreated: ordinal,
    ordinalTurnoverCreated: ordinal,
    transactionsCreated: sales,
    turnoverCreated: euros(sales * 2.35),
    customersServed: Math.ceil(sales / 3),
    sellerCount,
  };
}

export function wrappedYearWithoutPurchases(overrides: Partial<WrappedResponse> = {}): WrappedResponse {
  return wrappedYear({
    transactions: {
      transactionCount: 0,
      previousTransactionCount: 0,
      transactionPercentile: 100,
      transactionMaxAmount: 0,
      transactionHeatmap: emptyHeatmap(2027),
      hourHistogram: Array.from({ length: 24 }, () => 0),
      daytimeTransactionCount: 0,
    },
    totalSpent: euros(0),
    previousTotalSpent: euros(0),
    borrelSpent: euros(0),
    spentPercentile: 100,
    itemCount: 0,
    alcoholicItemCount: 0,
    distinctProducts: 0,
    topProducts: [],
    categories: [],
    biggestRound: undefined,
    topUps: { count: 0, total: euros(0) },
    fines: { count: 0, total: euros(0) },
    ...overrides,
  });
}

export function wrappedYearBefore(overrides: Partial<WrappedResponse> = {}): WrappedResponse {
  const base = wrappedYear();
  const heatmap = studentYear(2026, WEDNESDAY);
  heatmap[161] = 7;
  return wrappedYear({
    year: 2026,
    transactions: {
      ...base.transactions,
      transactionCount: base.transactions.previousTransactionCount,
      transactionHeatmap: heatmap,
      hourHistogram: base.transactions.hourHistogram.map((count, hour) => (hour === 16 ? 40 : count)),
    },
    totalSpent: base.previousTotalSpent,
    itemCount: 301,
    distinctProducts: 80,
    topProducts: [product(31, 'Coca-Cola Zero', 88, 0.8, 20), product(12, 'Hertog Jan', 71, 0.95, 9)],
    categories: [{ id: 1, name: 'Alcoholic', totalInclVat: euros(140) }],
    biggestRound: { items: 20, totalInclVat: euros(19), date: '2026-04-20T20:00:00.000Z' },
    topUps: { count: 9, total: euros(270) },
    fines: { count: 0, total: euros(0) },
    organs: [wrappedOrgan(7, 'BAC', 2, 10, 100)],
    ...overrides,
  });
}
