/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * @module helpers
 */

export const QUICK_BUY_SPOTS = 6;

const OWN_HALF_LIFE_DAYS = 90;
const SALES_HALF_LIFE_DAYS = 14;
const POPULARITY_WEIGHT = 2;
const MIN_POPULAR_BUYERS = 5;

/** How many purchases on one day contained a product. */
export interface DailyPurchases {
  productId: number;
  daysAgo: number;
  purchases: number;
}

/** Where a product was on a dock when it was last saved. */
export interface RememberedSpot {
  productId: number;
  spot: number;
  onDock: boolean;
}

function decayedPurchases(days: DailyPurchases[], halfLifeDays: number): Map<number, number> {
  const totals = new Map<number, number>();
  for (const { productId, daysAgo, purchases } of days) {
    totals.set(productId, (totals.get(productId) ?? 0) + purchases * 0.5 ** (daysAgo / halfLifeDays));
  }
  return totals;
}

/**
 * Scores products by someone's own purchases plus their share of the recent sales of a point of sale.
 * @param own - The person's own purchases. Empty when only popularity may count.
 * @param sales - The recent sales of the point of sale.
 * @param buyers - The number of different recent buyers per product. A product with fewer than five gets no
 * share, so a quiet point of sale does not give away what one person buys. Its sales do stay in the total.
 */
export function scoreProducts(
  own: DailyPurchases[], sales: DailyPurchases[], buyers: Map<number, number>,
): Map<number, number> {
  const scores = decayedPurchases(own, OWN_HALF_LIFE_DAYS);
  const recentSales = decayedPurchases(sales, SALES_HALF_LIFE_DAYS);
  const total = [...recentSales.values()].reduce((sum, value) => sum + value, 0);
  if (total === 0) return scores;
  for (const [productId, value] of recentSales) {
    if ((buyers.get(productId) ?? 0) < MIN_POPULAR_BUYERS) continue;
    scores.set(productId, (scores.get(productId) ?? 0) + POPULARITY_WEIGHT * (value / total));
  }
  return scores;
}

/**
 * Puts the best products on the dock and moves as few of them as possible.
 *
 * A product on the dock keeps its spot while it is among the best. A product that returns goes back to its
 * old spot when that is free, and other newcomers fill the free spots from the left.
 * @param scores - The score of every product that can be on the dock.
 * @param remembered - The spots as they were last saved.
 * @returns The product in each spot, or null for an empty spot.
 */
export function placeProducts(scores: Map<number, number>, remembered: RememberedSpot[]): (number | null)[] {
  const current = new Map(remembered.filter((r) => r.onDock).map((r) => [r.productId, r.spot]));
  const former = new Map(remembered.filter((r) => !r.onDock).map((r) => [r.productId, r.spot]));
  const best = [...scores]
    .filter(([, score]) => score > 0)
    .sort(([a, scoreA], [b, scoreB]) => scoreB - scoreA
      || Number(current.has(b)) - Number(current.has(a))
      || a - b)
    .slice(0, QUICK_BUY_SPOTS)
    .map(([productId]) => productId);

  const spots = new Array<number | null>(QUICK_BUY_SPOTS).fill(null);
  for (const known of [current, former]) {
    for (const productId of best) {
      const spot = known.get(productId);
      if (spot !== undefined && spots[spot] === null) spots[spot] = productId;
    }
  }
  for (const productId of best) {
    if (!spots.includes(productId)) spots[spots.indexOf(null)] = productId;
  }
  return spots;
}
