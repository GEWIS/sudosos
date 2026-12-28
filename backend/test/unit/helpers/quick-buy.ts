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

import { expect } from 'chai';
import { placeProducts, scoreProducts } from '../../../src/helpers/quick-buy';

const remember = (spots: (number | null)[], former: [number, number][] = []) => [
  ...spots.flatMap((productId, spot) => (productId === null ? [] : [{ productId, spot, onDock: true }])),
  ...former.map(([productId, spot]) => ({ productId, spot, onDock: false })),
];

describe('quick-buy', () => {
  describe('scoreProducts', () => {
    it('halves the weight of an own purchase every 90 days', () => {
      const scores = scoreProducts([
        { productId: 1, daysAgo: 0, purchases: 2 },
        { productId: 1, daysAgo: 90, purchases: 2 },
      ], [], new Map());

      expect(scores.get(1)).to.be.closeTo(3, 1e-9);
    });

    it('adds twice the share of recent sales, which halve every 14 days', () => {
      const scores = scoreProducts([{ productId: 1, daysAgo: 0, purchases: 1 }], [
        { productId: 1, daysAgo: 0, purchases: 6 },
        { productId: 2, daysAgo: 14, purchases: 12 },
      ], new Map([[1, 5], [2, 5]]));

      expect(scores.get(1)).to.be.closeTo(2, 1e-9);
      expect(scores.get(2)).to.be.closeTo(1, 1e-9);
    });

    it('gives no share to a product with four buyers, but counts its sales in the total', () => {
      const scores = scoreProducts([], [
        { productId: 1, daysAgo: 0, purchases: 5 },
        { productId: 2, daysAgo: 0, purchases: 15 },
      ], new Map([[1, 5], [2, 4]]));

      expect(scores.get(1)).to.be.closeTo(0.5, 1e-9);
      expect(scores.has(2)).to.be.false;
    });

    it('ignores sales rows with zero purchases without producing NaN', () => {
      const scores = scoreProducts([], [
        { productId: 1, daysAgo: 0, purchases: 0 },
      ], new Map([[1, 5]]));

      expect(scores.size).to.equal(0);
    });
  });

  describe('placeProducts', () => {
    it('orders the first dock by score and leaves out products without one', () => {
      const scores = new Map([[1, 1], [2, 5], [3, 3], [4, 0]]);

      expect(placeProducts(scores, [])).to.deep.equal([2, 3, 1, null, null, null]);
    });

    it('keeps every product in its spot when only the order of the scores changes', () => {
      const scores = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6]]);

      expect(placeProducts(scores, remember([1, 2, 3, 4, 5, 6]))).to.deep.equal([1, 2, 3, 4, 5, 6]);
    });

    it('gives a newcomer the spot of the product that left', () => {
      const scores = new Map([[1, 9], [2, 8], [3, 1], [4, 7], [5, 6], [6, 5], [7, 10]]);

      expect(placeProducts(scores, remember([1, 2, 3, 4, 5, 6]))).to.deep.equal([1, 2, 7, 4, 5, 6]);
    });

    it('returns a product to its old spot before a better newcomer picks one', () => {
      const scores = new Map([[1, 9], [2, 8], [7, 5], [8, 10]]);

      expect(placeProducts(scores, remember([1, null, null, 2], [[7, 1]])))
        .to.deep.equal([1, 7, 8, 2, null, null]);
    });

    it('gives a contested old spot to the best returning product', () => {
      const scores = new Map([[1, 9], [7, 5], [8, 6]]);

      expect(placeProducts(scores, remember([1], [[7, 2], [8, 2]]))).to.deep.equal([1, 7, 8, null, null, null]);
    });

    it('prefers a product that is on the dock in a tie, then the lowest id', () => {
      const scores = new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1]]);

      expect(placeProducts(scores, remember([8]))).to.deep.equal([8, 1, 2, 3, 4, 5]);
    });
  });
});
