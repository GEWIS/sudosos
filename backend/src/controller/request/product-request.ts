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
 * This is the module page of the product-request.
 *
 * @module catalogue/products
 */

import { z } from 'zod';
import { DineroObject } from '../response/dinero-object';

/**
 * Base parameters shared between product create and update requests.
 */
export interface BaseProductParams {
  priceInclVat: DineroObject;
  vat: number;
  category: number;
  alcoholPercentage: number;
  name: string;
  featured?: boolean;
  preferred?: boolean;
  priceList?: boolean;
}

/**
 * Parameters for creating a new `product`.
 */
export default interface CreateProductParams extends BaseProductParams {
  ownerId: number;
}

/**
 * Parameters for updating an existing `product`.
 */
export interface UpdateProductParams extends BaseProductParams {
  id: number;
}

/**
 * Union of create and update product params.
 */
export type ProductRequest = UpdateProductParams | CreateProductParams;

export const CreateProductRequest = z.object({
  name: z.string().meta({ description: 'Name of the product, trimmed, at most 64 characters' }),
  priceInclVat: DineroObject.meta({ description: 'Price of the product' }),
  vat: z.number().meta({ description: 'VAT group ID of the product' }),
  category: z.number().meta({ description: 'Category of the product' }),
  alcoholPercentage: z.number().meta({ description: 'Alcohol percentage of the product in 2 decimals, between 0 and 100' }),
  featured: z.boolean().optional().meta({ description: 'If product is featured' }),
  preferred: z.boolean().optional().meta({ description: 'If product is preferred' }),
  priceList: z.boolean().optional().meta({ description: 'If product is shown on narrowcasting screens' }),
  ownerId: z.number().meta({ description: 'ID of the owner' }),
}).meta({ id: 'CreateProductRequest', description: 'API Request for creating a `product` entity.' });
export type CreateProductRequest = z.infer<typeof CreateProductRequest>;

export const UpdateProductRequest = z.object({
  name: z.string().meta({ description: 'Name of the product, trimmed, at most 64 characters' }),
  priceInclVat: DineroObject.meta({ description: 'Price of the product' }),
  vat: z.number().meta({ description: 'VAT group ID of the product' }),
  category: z.number().meta({ description: 'Category of the product' }),
  alcoholPercentage: z.number().meta({ description: 'Alcohol percentage of the product in 2 decimals, between 0 and 100' }),
  featured: z.boolean().optional().meta({ description: 'If product is featured. Omit to keep the current value.' }),
  preferred: z.boolean().optional().meta({ description: 'If product is preferred. Omit to keep the current value.' }),
  priceList: z.boolean().optional().meta({ description: 'If product should be shown on narrowcasting screens. Omit to keep the current value.' }),
}).meta({ id: 'UpdateProductRequest', description: 'API Request for updating a `product` entity.' });
export type UpdateProductRequest = z.infer<typeof UpdateProductRequest>;
