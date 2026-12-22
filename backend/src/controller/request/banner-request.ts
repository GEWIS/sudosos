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
 * @module banners
 */

import { z } from 'zod';

const BannerRequest = z.object({
  name: z.string().meta({ description: 'Name/label of the banner' }),
  duration: z.int().meta({ description: 'How long the banner should be shown (in seconds)' }),
  active: z.boolean().optional().meta({ description: 'Whether the banner is active. Overrides start and end date' }),
  startDate: z.string().meta({ description: 'The starting date from which the advertisement should be shown' }),
  endDate: z.string().meta({ description: 'The end date from which the banner should no longer be shown' }),
}).meta({ id: 'BannerRequest', description: 'API Request for creating a `banner` entity.' });
type BannerRequest = z.infer<typeof BannerRequest>;

export default BannerRequest;
