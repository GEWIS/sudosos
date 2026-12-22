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
 * This is the module page of the point-of-sale-response.
 *
 * @module catalogue/point-of-sale
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { ContainerWithProductsResponse } from './container-response';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';
import RoleResponse from './rbac/role-response';
import { nullable } from '../../openapi/nullable';

export const BasePointOfSaleResponse = BaseResponse.extend({
  name: z.string().meta({ description: 'The name of the point-of-sale.' }),
  revision: z.number().meta({ description: 'Revision of the POS' }),
  useAuthentication: z.boolean().meta({ description: 'Whether this POS requires users to authenticate themselves before making a transaction' }),
}).meta({ id: 'BasePointOfSaleResponse', description: 'Base API Response for the `point of sale` entity.' });
export type BasePointOfSaleResponse = z.infer<typeof BasePointOfSaleResponse>;

export const PointOfSaleResponse = BasePointOfSaleResponse.extend({
  owner: BaseUserResponse.meta({ description: 'The owner of the point-of-sale.' }),
  user: BaseUserResponse.meta({ description: 'The dedicated user account this POS authenticates as.' }),
  revision: z.number().meta({ description: 'Revision of the POS' }),
  useAuthentication: z.boolean().meta({ description: 'Whether this POS requires users to authenticate themselves before making a transaction' }),
  cashierRoles: z.array(RoleResponse).meta({ description: 'The roles that are cashiers of this POS' }),
  theme: nullable(z.string()).meta({ description: 'Key of the theme this POS shows, like grolsch-green. A POS without authentication shows the theme of its owner organ. Null means the default theme.' }),
  containerCount: z.int().meta({ description: 'The number of containers in this POS' }),
}).meta({ id: 'PointOfSaleResponse', description: 'API Response for the `point of sale` entity.' });
export type PointOfSaleResponse = z.infer<typeof PointOfSaleResponse>;

export const PaginatedPointOfSaleResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(PointOfSaleResponse).meta({ description: 'Returned points of sale' }),
}).meta({ id: 'PaginatedPointOfSaleResponse', description: 'Paginated API Response for the `point of sale` entity.' });
export type PaginatedPointOfSaleResponse = z.infer<typeof PaginatedPointOfSaleResponse>;

export const PointOfSaleWithContainersResponse = PointOfSaleResponse.extend({
  containers: z.array(ContainerWithProductsResponse).meta({ description: 'The containers in the point-of-sale.' }),
}).meta({ id: 'PointOfSaleWithContainersResponse', description: 'API Response for the `point of sale` entity, including its containers and their products.' });
export type PointOfSaleWithContainersResponse = z.infer<typeof PointOfSaleWithContainersResponse>;

export const PointOfSaleAssociateResponse = BaseUserResponse.extend({
  email: z.string().optional().meta({ description: 'The email of the user. Only included if the caller may read the email of all users' }),
}).meta({ id: 'PointOfSaleAssociateResponse', description: 'A user associated with a `point of sale`. Everyone who may read the POS sees these users, so it only identifies them.' });
export type PointOfSaleAssociateResponse = z.infer<typeof PointOfSaleAssociateResponse>;

export const UserWithIndex = PointOfSaleAssociateResponse.extend({
  index: z.number().meta({ description: 'Stable position index for sorting' }),
}).meta({ id: 'UserWithIndex', description: 'A `PointOfSaleAssociateResponse` augmented with a stable position index, used to keep the POS owner members rendering in a consistent order across requests.' });
export type UserWithIndex = z.infer<typeof UserWithIndex>;

export const PointOfSaleAssociateUsersResponse = z.object({
  owner: PointOfSaleAssociateResponse.meta({ description: 'Owner of the POS' }),
  ownerMembers: z.array(UserWithIndex).meta({ description: 'Members that belong to the owner with stable indices' }),
  cashiers: z.array(PointOfSaleAssociateResponse).meta({ description: 'Users that belong to at least one cashier role of this point of sale' }),
}).meta({ id: 'PointOfSaleAssociateUsersResponse', description: 'API Response describing who is associated with a `point of sale`: its owner, the owner\'s organ members, and the cashier users (users holding at least one of the POS\'s cashier roles).' });
export type PointOfSaleAssociateUsersResponse = z.infer<typeof PointOfSaleAssociateUsersResponse>;
