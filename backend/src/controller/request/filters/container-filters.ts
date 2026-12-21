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
 * This is the module page of the container-filters.
 *
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asBoolean, asNumber, asString } from '../../../helpers/validators';
import { ContainerFilterParameters } from '../../../service/container-service';

/**
 * Parse container filter parameters from the query string of an HTTP GET request.
 */
export function parseGetContainerFilters(
  req: RequestWithToken,
  options: { includeOwnerId?: boolean; includePublic?: boolean } = {},
): ContainerFilterParameters {
  const { includeOwnerId = true, includePublic = true } = options;

  const filters: ContainerFilterParameters = {
    ownerId: includeOwnerId ? asNumber(req.query.ownerId) : undefined,
    containerName: asString(req.query.containerName),
    public: includePublic ? asBoolean(req.query.public) : undefined,
  };

  return filters;
}
