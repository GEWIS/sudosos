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
 * This is the module page of the permission-vocabulary-response.
 *
 * @module rbac
 */

import { z } from 'zod';

const PermissionVocabularyResponse = z.object({
  entity: z.string().meta({ description: 'The name of the entity the permission is about.' }),
  action: z.string().meta({ description: 'The action on the entity.' }),
  relations: z.array(z.string()).meta({ description: 'Every relation a check can pass for this pair. Always contains \'all\'.' }),
  attributes: z.array(z.string()).meta({ description: 'The named attributes a check asks for, besides \'*\'. Empty when every check asks for all attributes, so only \'*\' grants access.' }),
}).meta({ id: 'PermissionVocabularyResponse' });
type PermissionVocabularyResponse = z.infer<typeof PermissionVocabularyResponse>;

export default PermissionVocabularyResponse;
