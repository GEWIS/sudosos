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
 * This is the module page of the product-response.
 *
 * @module catalogue/products
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { ProductCategoryResponse } from './product-category-response';
import { PaginationResult } from '../../helpers/pagination';
import { DineroObject } from './dinero-object';
import { BaseVatGroupResponse } from './vat-group-response';
import { nullable } from '../../openapi/nullable';

export const BaseProductResponse = BaseResponse.extend({
  name: z.string().meta({ description: 'The name of the product.' }),
  revision: z.int().meta({ description: 'The product revision ID' }),
  priceInclVat: DineroObject.meta({ description: 'The price of the product.' }),
  vat: BaseVatGroupResponse.meta({ description: 'The VAT percentage' }),
}).meta({ id: 'BaseProductResponse', description: 'Base API Response for the `product` entity.' });
export type BaseProductResponse = z.infer<typeof BaseProductResponse>;

export const ProductResponse = BaseProductResponse.extend({
  owner: BaseUserResponse.meta({ description: 'The owner of the product.' }),
  category: ProductCategoryResponse.meta({ description: 'The category the product belongs to.' }),
  priceExclVat: DineroObject.meta({ description: 'The price of the product excluding VAT' }),
  image: nullable(z.string()).meta({ description: 'The file name of the picture representing this product, or null if it has none' }),
  alcoholPercentage: z.number().meta({ description: 'The percentage of alcohol in this product.' }),
  featured: z.boolean().meta({ description: 'If product is featured' }),
  preferred: z.boolean().meta({ description: 'If product is preferred' }),
  priceList: z.boolean().meta({ description: 'If product is shown on narrow casting screens' }),
}).meta({ id: 'ProductResponse', description: 'API Response for the `product` entity.' });
export type ProductResponse = z.infer<typeof ProductResponse>;

export const PaginatedProductResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(ProductResponse).meta({ description: 'Returned products' }),
}).meta({ id: 'PaginatedProductResponse', description: 'Paginated API Response for the `product` entity.' });
export type PaginatedProductResponse = z.infer<typeof PaginatedProductResponse>;
