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
 * This is the module page of the action-response.
 *
 * @module rbac
 */

import { z } from 'zod';
import RelationResponse from './relation-response';

const ActionResponse = z.object({
  action: z.string().meta({ description: 'The name of the action performed on the entity.' }),
  relations: z.array(RelationResponse).meta({ description: 'The ownership relations with permissions.' }),
}).meta({ id: 'ActionResponse' });
type ActionResponse = z.infer<typeof ActionResponse>;

export default ActionResponse;
