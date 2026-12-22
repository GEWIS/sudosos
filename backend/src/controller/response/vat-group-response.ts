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
 * This is the module page of the vat-group-response.
 *
 * @module catalogue/vat
 */

import { z } from 'zod';
import { PaginationResult } from '../../helpers/pagination';
import BaseResponse from './base-response';

export const BaseVatGroupResponse = BaseResponse.extend({
  percentage: z.number().meta({ description: 'Percentage of VAT' }),
  hidden: z.boolean().meta({ description: 'Whether VAT should be hidden' }),
}).meta({ id: 'BaseVatGroupResponse', description: 'Base API Response for the `vat group` entity.' });
export type BaseVatGroupResponse = z.infer<typeof BaseVatGroupResponse>;

export const VatGroupResponse = BaseVatGroupResponse.extend({
  name: z.string().meta({ description: 'Name of the VAT group' }),
  deleted: z.boolean().meta({ description: 'Whether this group is soft-deleted' }),
}).meta({ id: 'VatGroupResponse', description: 'API Response for the `vat group` entity.' });
export type VatGroupResponse = z.infer<typeof VatGroupResponse>;

export const PaginatedVatGroupResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(VatGroupResponse).meta({ description: 'Returned VAT groups' }),
}).meta({ id: 'PaginatedVatGroupResponse', description: 'Paginated API Response for the `vat group` entity.' });
export type PaginatedVatGroupResponse = z.infer<typeof PaginatedVatGroupResponse>;
