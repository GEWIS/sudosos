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
 * This is the module page of the vat-group-filters.
 *
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asBoolean, asNumber } from '../../../helpers/validators';
import { VatGroupFilterParameters } from '../../../service/vat-group-service';

/**
 * Parse VAT group filter parameters from the query string of an HTTP GET request.
 */
export function parseGetVatGroupsFilters(req: RequestWithToken): VatGroupFilterParameters {
  return {
    vatGroupId: asNumber(req.query.vatGroupId),
    name: req.query.name as string,
    percentage: asNumber(req.query.percentage),
    deleted: asBoolean(req.query.deleted),
    hidden: asBoolean(req.query.hidden),
  };
}
