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
 * This is the module page of the point-of-sale-request.
 *
 * @module catalogue/point-of-sale
 */

import { z } from 'zod';

/**
 * Base parameters shared between point-of-sale create and update requests.
 */
export interface BasePointOfSaleParams {
  containers: number[],
  name: string,
  useAuthentication: boolean,
  cashierRoleIds?: number[],
}

/**
 * Parameters for creating a new `point of sale`.
 */
export interface CreatePointOfSaleParams extends BasePointOfSaleParams {
  ownerId: number,
}

/**
 * Parameters for updating an existing `point of sale`.
 */
export interface UpdatePointOfSaleParams extends BasePointOfSaleParams {
  id: number,
}

export const CreatePointOfSaleRequest = z.object({
  name: z.string().meta({ description: 'Name of the POS, trimmed, at most 64 characters' }),
  useAuthentication: z.boolean().meta({ description: 'Whether this POS requires users to authenticate themselves before making a transaction' }),
  containers: z.array(z.int()).meta({ description: 'IDs of the containers to add to the POS' }),
  ownerId: z.int().meta({ description: 'ID of the organ that will own the POS.' }),
  cashierRoleIds: z.array(z.int()).optional().meta({ description: 'Users that have at least one of the given roles can create transactions in this POS (but not open/close/edit it)' }),
}).meta({ id: 'CreatePointOfSaleRequest', description: 'API Request for creating a `point of sale` entity.' });
export type CreatePointOfSaleRequest = z.infer<typeof CreatePointOfSaleRequest>;

export const UpdatePointOfSaleRequest = z.object({
  name: z.string().meta({ description: 'Name of the POS, trimmed, at most 64 characters' }),
  useAuthentication: z.boolean().meta({ description: 'Whether this POS requires users to authenticate themselves before making a transaction' }),
  containers: z.array(z.int()).meta({ description: 'IDs of the containers the POS should have' }),
  cashierRoleIds: z.array(z.int()).optional().meta({ description: 'Users that have at least one of the given roles can create transactions in this POS (but not open/close/edit it)' }),
}).meta({ id: 'UpdatePointOfSaleRequest', description: 'API Request for updating a `point of sale` entity.' });
export type UpdatePointOfSaleRequest = z.infer<typeof UpdatePointOfSaleRequest>;
