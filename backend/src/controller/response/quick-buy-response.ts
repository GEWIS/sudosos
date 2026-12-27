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
 * @typedef {object} QuickBuySpotResponse
 * @property {integer} spot.required - The spot on the dock, from 0 on the left to 5
 * @property {integer} containerId.required - The container to buy the product from
 * @property {integer} productId.required - The product in this spot
 */
export interface QuickBuySpotResponse {
  spot: number;
  containerId: number;
  productId: number;
}

/**
 * @typedef {object} QuickBuyResponse
 * @property {boolean} personal.required - Whether the user's own purchases were used. False for the popular products of the point of sale
 * @property {Array<QuickBuySpotResponse>} spots.required - The filled spots from left to right. A spot that is missing is empty
 */
export interface QuickBuyResponse {
  personal: boolean;
  spots: QuickBuySpotResponse[];
}
