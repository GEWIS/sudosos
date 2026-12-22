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
 * This is the module page of the product-category-response.
 *
 * @module catalogue/product-categories
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { PaginationResult } from '../../helpers/pagination';

export const ProductCategoryResponse = BaseResponse.extend({
  name: z.string().meta({ description: 'The name of the productCategory.' }),
  parent: z.lazy((): z.ZodType<ProductCategoryResponse> => ProductCategoryResponse).optional().meta({ description: 'The parent category, or omitted for root categories.' }),
  deletedAt: z.string().optional().meta({ description: 'When the category was deleted, or omitted if it is not deleted. Deleted categories still show up through old product revisions and reports.' }),
}).meta({ id: 'ProductCategoryResponse', description: 'API Response for the `product category` entity. Includes a nested `parent` so the full ancestor chain can be walked client-side.' });
// An interface, because a type alias cannot refer to itself through the schema.
export interface ProductCategoryResponse extends z.infer<typeof ProductCategoryResponse> {}

export const PaginatedProductCategoryResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(ProductCategoryResponse).meta({ description: 'Returned product categories' }),
}).meta({ id: 'PaginatedProductCategoryResponse', description: 'Paginated API Response for the `product category` entity.' });
export type PaginatedProductCategoryResponse = z.infer<typeof PaginatedProductCategoryResponse>;
