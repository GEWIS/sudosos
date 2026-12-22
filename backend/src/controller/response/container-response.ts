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
 * This is the module page of the container-response.
 *
 * @module catalogue/containers
 */

import { z } from 'zod';
import { ProductResponse } from './product-response';
import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';

export const BaseContainerResponse = BaseResponse.extend({
  name: z.string().meta({ description: 'The name of the container.' }),
  public: z.boolean().meta({ description: 'Public status of the container.' }),
  revision: z.int().meta({ description: 'The container revision.' }),
}).meta({ id: 'BaseContainerResponse', description: 'Base API Response for the `container` entity.' });
export type BaseContainerResponse = z.infer<typeof BaseContainerResponse>;

export const ContainerResponse = BaseContainerResponse.extend({
  owner: BaseUserResponse.meta({ description: 'The owner of the container.' }),
}).meta({ id: 'ContainerResponse', description: 'API Response for the `container` entity.' });
export type ContainerResponse = z.infer<typeof ContainerResponse>;

export const PaginatedContainerResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(ContainerResponse).meta({ description: 'Returned containers' }),
}).meta({ id: 'PaginatedContainerResponse', description: 'Paginated API Response for the `container` entity.' });
export type PaginatedContainerResponse = z.infer<typeof PaginatedContainerResponse>;

export const ContainerWithProductsResponse = ContainerResponse.extend({
  products: z.array(ProductResponse).meta({ description: 'The products in the container.' }),
}).meta({ id: 'ContainerWithProductsResponse', description: 'API Response for the `container` entity, including its products.' });
export type ContainerWithProductsResponse = z.infer<typeof ContainerWithProductsResponse>;

export const PaginatedContainerWithProductResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(ContainerWithProductsResponse).meta({ description: 'Returned containers' }),
}).meta({ id: 'PaginatedContainerWithProductResponse', description: 'Paginated API Response for the `container` entity, with each container\'s products inlined.' });
export type PaginatedContainerWithProductResponse = z.infer<typeof PaginatedContainerWithProductResponse>;
