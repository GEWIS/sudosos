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
 * This is the module page of the organ-settings-request.
 *
 * @module internal/organ-settings
 */

import { z } from 'zod';
import { THEME_TIERS } from '../../entity/organ-setting';

export const PatchOrganSettingsRequest = z.object({
  theme: z.string().nullable().optional().meta({ description: 'Key of the organ\'s theme, like grolsch-green. Null removes the theme.' }),
  themeTier: z.enum(THEME_TIERS).nullable().optional().meta({ description: 'How strongly the theme is preferred. Null resets it to committee.' }),
}).meta({ id: 'PatchOrganSettingsRequest' });
export type PatchOrganSettingsRequest = z.infer<typeof PatchOrganSettingsRequest>;
