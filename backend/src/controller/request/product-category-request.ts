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
 * This is the module page of the product-category-request.
 *
 * @module catalogue/product-categories
 */

import { z } from 'zod';

const ProductCategoryRequest = z.object({
  name: z.string().meta({ description: 'Name/label of the productCategory' }),
  parentCategoryId: z.int().nullable().optional().meta({ description: 'ID of the parent product category; pass null to make it a root category' }),
}).meta({ id: 'ProductCategoryRequest', description: 'API Request for creating or updating a `product category` entity.' });
type ProductCategoryRequest = z.infer<typeof ProductCategoryRequest>;

export default ProductCategoryRequest;
