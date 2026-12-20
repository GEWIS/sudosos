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
 * This is the module page of the request-body helper.
 *
 * @module helpers
 */

import { Request } from 'express';

/**
 * Returns the request body as a partial object, or an empty object when the
 * body is missing or not a plain JSON object (e.g. `null`, an array, or a string).
 *
 * Policies run before the handler and may see bodies that have not been
 * validated (routes without a `body` schema, or `allowBlankTarget`). Use this
 * helper there instead of casting `req.body` directly.
 * @param req - The incoming request.
 */
export function getRequestBody<T extends object>(req: Request): Partial<T> {
  const { body } = req;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return {};
  return body as Partial<T>;
}
