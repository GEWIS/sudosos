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

import { z } from 'zod';

export const CreateInactiveAdministrativeCostRequest = z.object({
  forId: z.int().meta({ description: 'The user of the inactive administrative cost' }),
}).meta({ id: 'CreateInactiveAdministrativeCostRequest' });
export type CreateInactiveAdministrativeCostRequest = z.infer<typeof CreateInactiveAdministrativeCostRequest>;

export const HandoutInactiveAdministrativeCostsRequest = z.object({
  userIds: z.array(z.int()).meta({ description: 'The users that should be handed an inactive administrative cost request.' }),
}).meta({ id: 'HandoutInactiveAdministrativeCostsRequest' });
export type HandoutInactiveAdministrativeCostsRequest = z.infer<typeof HandoutInactiveAdministrativeCostsRequest>;
