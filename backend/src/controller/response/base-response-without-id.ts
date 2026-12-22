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
 * @hidden
 * @module
 */

import { z } from 'zod';

const BaseResponseWithoutId = z.object({
  createdAt: z.string().optional().meta({ description: 'The creation Date of the entity.' }),
  updatedAt: z.string().optional().meta({ description: 'The last update Date of the entity.' }),
  version: z.int().optional().meta({ description: 'The version of the entity.' }),
}).meta({ id: 'BaseResponseWithoutId', description: 'Standard timestamp/version fields every response shares, without an `id`. Responses that key on a UUID (or any non-integer identifier) extend this and add their own `id` field. Responses keyed on an integer id extend `BaseResponse` instead, which adds `id: number`. Parallel to `BaseEntityWithoutId` on the entity side.' });
type BaseResponseWithoutId = z.infer<typeof BaseResponseWithoutId>;

export default BaseResponseWithoutId;
