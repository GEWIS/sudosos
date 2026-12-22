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
import BaseResponse from './base-response';
import { PaginationResult } from '../../helpers/pagination';

export const BannerResponse = BaseResponse.extend({
  name: z.string().meta({ description: 'Name/label of the banner' }),
  image: z.string().nullable().optional().meta({ description: 'Location of the image' }),
  duration: z.number().meta({ description: 'How long the banner should be shown (in seconds)' }),
  active: z.boolean().meta({ description: 'Whether the banner is active. Overrides start and end date' }),
  startDate: z.string().meta({ description: 'The starting date from which the banner should be shown' }),
  endDate: z.string().meta({ description: 'The end date from which the banner should no longer be shown' }),
}).meta({ id: 'BannerResponse', description: 'API Response for the `banner` entity.' });
export type BannerResponse = z.infer<typeof BannerResponse>;

export const PaginatedBannerResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BannerResponse).meta({ description: 'Returned banners' }),
}).meta({ id: 'PaginatedBannerResponse', description: 'Paginated API Response for the `banner` entity.' });
export type PaginatedBannerResponse = z.infer<typeof PaginatedBannerResponse>;
