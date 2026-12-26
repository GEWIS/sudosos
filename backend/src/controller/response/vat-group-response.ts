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

import { PaginationResult } from '../../helpers/pagination';
import BaseResponse from './base-response';

/**
 * Base API Response for the `vat group` entity.
 * @typedef {allOf|BaseResponse} BaseVatGroupResponse
 * @property {number} percentage.required - Percentage of VAT
 * @property {boolean} hidden.required - Whether VAT should be hidden
 */
export interface BaseVatGroupResponse extends BaseResponse {
  percentage: number,
  hidden: boolean,
}

/**
 * API Response for the `vat group` entity.
 * @typedef {allOf|BaseVatGroupResponse} VatGroupResponse
 * @property {string} name.required - Name of the VAT group
 * @property {boolean} deleted.required - Whether this group is soft-deleted
 */
export interface VatGroupResponse extends BaseVatGroupResponse {
  name: string,
  deleted: boolean,
}

/**
 * Paginated API Response for the `vat group` entity.
 * @typedef {object} PaginatedVatGroupResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<VatGroupResponse>} records.required - Returned VAT groups
 */
export interface PaginatedVatGroupResponse {
  _pagination: PaginationResult,
  records: VatGroupResponse[],
}
