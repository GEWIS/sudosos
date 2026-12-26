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
 * @module catalogue/point-of-sale
 */

export interface BasePointOfSaleParams {
  containers: number[],
  name: string,
  useAuthentication: boolean,
  cashierRoleIds?: number[],
  themeOverride?: string | null,
}

export interface CreatePointOfSaleParams extends BasePointOfSaleParams {
  ownerId: number,
}

export interface UpdatePointOfSaleParams extends BasePointOfSaleParams {
  id: number,
}

export interface UpdatePointOfSaleWithRevisionParams extends UpdatePointOfSaleParams {
  revision: number,
}

/**
 * API Request for creating a `point of sale` entity.
 * @typedef {object} CreatePointOfSaleRequest
 * @property {string} name.required - Name of the POS, trimmed, at most 64 characters
 * @property {boolean} useAuthentication.required - Whether this POS requires users to
 * authenticate themselves before making a transaction
 * @property {Array<integer>} containers.required - IDs of the containers to add to the POS
 * @property {integer} ownerId.required - ID of the organ that will own the POS.
 * @property {Array<integer>} cashierRoleIds - Users that have at least one of the given roles
 * can create transactions in this POS (but not open/close/edit it)
 * @property {string} themeOverride - Key of the theme this POS shows, like grolsch-green. Null or omitted
 * picks the theme automatically. - json:{"nullable":true}
 */
export interface CreatePointOfSaleRequest extends BasePointOfSaleParams {
  ownerId: number,
}

/**
 * API Request for updating a `point of sale` entity.
 * @typedef {object} UpdatePointOfSaleRequest
 * @property {string} name.required - Name of the POS, trimmed, at most 64 characters
 * @property {boolean} useAuthentication.required - Whether this POS requires users to
 * authenticate themselves before making a transaction
 * @property {Array<integer>} containers.required - IDs of the containers the POS should have
 * @property {Array<integer>} cashierRoleIds - Users that have at least one of the given roles
 * can create transactions in this POS (but not open/close/edit it)
 * @property {string} themeOverride - Key of the theme this POS shows, like grolsch-green. Null picks the
 * theme automatically. Omit it to keep the current one. - json:{"nullable":true}
 * @property {integer} revision.required - The revision the caller edited. The update is refused when the point of sale has a newer one
 */
export interface UpdatePointOfSaleRequest extends BasePointOfSaleParams {
  revision: number,
}
