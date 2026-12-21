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
 * This is the module page of the product-filters.
 *
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asBoolean, asDinero, asNumber, asString } from '../../../helpers/validators';
import { InvalidInputError } from '../../../errors';
import { ProductFilterParameters } from '../../../service/product-service';

/**
 * Parse product filter parameters from the query string of an HTTP GET request. Throws when
 * `productRevision` is provided without a `productId`, since filtering by revision requires
 * knowing which product's revision history to look in.
 */
export function parseGetProductFilters(
  req: RequestWithToken,
  options: { includeOwnerId?: boolean } = {},
): ProductFilterParameters {
  const { includeOwnerId = true } = options;

  if (req.query.productRevision !== undefined && req.query.productId === undefined) {
    throw new InvalidInputError('Cannot filter on a revision, when there is no id given');
  }

  const productRevision = asNumber(req.query.productRevision);
  if (productRevision !== undefined && !Number.isSafeInteger(productRevision)) {
    throw new InvalidInputError(`Input '${req.query.productRevision}' is not an integer.`);
  }

  const filters: ProductFilterParameters = {
    productId: asNumber(req.query.productId),
    productRevision,
    ownerId: includeOwnerId ? asNumber(req.query.ownerId) : undefined,
    categoryId: asNumber(req.query.categoryId),
    categoryName: asString(req.query.categoryName),
    vatGroupId: asNumber(req.query.vatGroupId),
    productName: asString(req.query.productName),
    priceInclVat: asDinero(req.query.priceInclVat),
    alcoholPercentage: asNumber(req.query.alcoholPercentage),
    alcoholic: asBoolean(req.query.alcoholic),
    featured: asBoolean(req.query.featured),
    preferred: asBoolean(req.query.preferred),
    priceList: asBoolean(req.query.priceList),
  };

  return filters;
}
