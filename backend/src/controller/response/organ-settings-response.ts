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
 * This is the module page of the organ-settings-response.
 *
 * @module internal/organ-settings
 */

import { z } from 'zod';
import { THEME_TIERS } from '../../entity/organ-setting';
import { nullable } from '../../openapi/nullable';

export const OrganSettingsResponse = z.object({
  theme: nullable(z.string()).meta({ description: 'Key of the organ\'s theme, like grolsch-green, or null for none' }),
  themeTier: z.enum(THEME_TIERS).meta({ description: 'How strongly the theme is preferred' }),
}).meta({ id: 'OrganSettingsResponse' });
export type OrganSettingsResponse = z.infer<typeof OrganSettingsResponse>;

export const OrganBrandingResponse = z.object({
  organId: z.int().meta({ description: 'The ID of the organ' }),
  theme: z.string().meta({ description: 'Key of the organ\'s theme, like grolsch-green' }),
  themeTier: z.enum(THEME_TIERS).meta({ description: 'A fraternity theme wins over a committee theme' }),
}).meta({ id: 'OrganBrandingResponse' });
export type OrganBrandingResponse = z.infer<typeof OrganBrandingResponse>;
