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
 * This is the module page of the point-of-sale-filters.
 *
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asBoolean, asNumber, asString } from '../../../helpers/validators';
import { PointOfSaleParameters } from '../../../service/point-of-sale-service';

/**
 * Parse point of sale filter parameters from the query string of an HTTP GET request.
 */
export function parseGetPointOfSaleFilters(req: RequestWithToken): PointOfSaleParameters {
  return {
    name: asString(req.query.name)?.trim() || undefined,
    ownerId: asNumber(req.query.ownerId),
    useAuthentication: asBoolean(req.query.useAuthentication),
  };
}
