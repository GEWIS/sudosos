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

import BaseResponse from './base-response';
import { ContainerWithProductsResponse } from './container-response';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';
import RoleResponse from './rbac/role-response';
import { OpeningCategoriesResponse } from './server-settings-response';

/**
 * Minimal API Response for the `point of sale` entity, carrying only the id and revision.
 * @typedef {allOf|BaseResponse} BasePointOfSaleInfoResponse
 * @property {number} revision.required - Revision of the POS
 */
export interface BasePointOfSaleInfoResponse extends BaseResponse {
  revision: number,
}

/**
 * Base API Response for the `point of sale` entity.
 * @typedef {allOf|BaseResponse} BasePointOfSaleResponse
 * @property {string} name.required - The name of the point-of-sale.
 * @property {number} revision.required - Revision of the POS
 * @property {boolean} useAuthentication.required - Whether this POS requires users to
 * authenticate themselves before making a transaction
 */
export interface BasePointOfSaleResponse extends BaseResponse {
  name: string,
  revision: number,
  useAuthentication: boolean,
}
/**
 * API Response for the `point of sale` entity.
 * @typedef {allOf|BasePointOfSaleResponse} PointOfSaleResponse
 * @property {BaseUserResponse} owner.required - The owner of the point-of-sale.
 * @property {BaseUserResponse} user.required - The dedicated user account this POS authenticates as.
 * @property {number} revision.required - Revision of the POS
 * @property {boolean} useAuthentication.required - Whether this POS requires users to
 * authenticate themselves before making a transaction
 * @property {Array<RoleResponse>} cashierRoles.required - The roles that are
 * cashiers of this POS
 * @property {string} theme.required - Key of the theme this POS shows, like grolsch-green: themeOverride if
 * set, otherwise the theme of its owner organ for a POS without authentication. Null means the default
 * theme. - json:{"nullable":true}
 * @property {string} themeOverride.required - Key of the theme picked for this POS, or null when its theme is
 * picked automatically - json:{"nullable":true}
 * @property {integer} containerCount.required - The number of containers in this POS
 * @property {OpeningCategoriesResponse} openingCategories.required - The product categories every POS
 * opens on, from the server settings
 */
export interface PointOfSaleResponse extends BasePointOfSaleResponse {
  owner: BaseUserResponse,
  user: BaseUserResponse,
  revision: number,
  useAuthentication: boolean;
  cashierRoles: RoleResponse[]
  theme: string | null;
  themeOverride: string | null;
  containerCount: number;
  openingCategories: OpeningCategoriesResponse;
}

/**
 * Paginated API Response for the `point of sale` entity.
 * @typedef {object} PaginatedPointOfSaleResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<PointOfSaleResponse>} records.required - Returned points of sale
 */
export interface PaginatedPointOfSaleResponse {
  _pagination: PaginationResult,
  records: (PointOfSaleResponse | PointOfSaleWithContainersResponse)[],
}

/**
 * API Response for the `point of sale` entity, including its containers and their products.
 * @typedef {allOf|PointOfSaleResponse} PointOfSaleWithContainersResponse
 * @property {Array<ContainerWithProductsResponse>} containers.required - The containers
 * in the point-of-sale.
 */
export interface PointOfSaleWithContainersResponse extends PointOfSaleResponse {
  containers: ContainerWithProductsResponse[],
}

/**
 * A user associated with a `point of sale`. Everyone who may read the POS sees these users,
 * so it only identifies them.
 * @typedef {allOf|BaseUserResponse} PointOfSaleAssociateResponse
 * @property {string} email - The email of the user. Only included if the caller may read the email of all users
 */
export interface PointOfSaleAssociateResponse extends BaseUserResponse {
  email?: string;
}

/**
 * A `PointOfSaleAssociateResponse` augmented with a stable position index, used to keep the
 * POS owner members rendering in a consistent order across requests.
 * @typedef {allOf|PointOfSaleAssociateResponse} UserWithIndex
 * @property {number} index.required - Stable position index for sorting
 */
export interface UserWithIndex extends PointOfSaleAssociateResponse {
  index: number;
}

/**
 * API Response describing who is associated with a `point of sale`: the organ that owns it
 * and the users who may ring up a sale for someone else on it.
 * @typedef {object} PointOfSaleAssociateUsersResponse
 * @property {PointOfSaleAssociateResponse} owner.required - The organ that owns the POS, always
 * included; it identifies the owner and is not itself a seller
 * @property {Array<UserWithIndex>} ownerMembers.required - Active, non-deleted members of the
 * owning organ who accepted the current terms of service when required, with stable indices
 * @property {Array<PointOfSaleAssociateResponse>} cashiers.required - Active, non-deleted users
 * authorised to sell through the POS's cashier roles who accepted the current terms of service
 * when required
 */
export interface PointOfSaleAssociateUsersResponse {
  owner: PointOfSaleAssociateResponse,
  ownerMembers: UserWithIndex[],
  cashiers: PointOfSaleAssociateResponse[],
}
