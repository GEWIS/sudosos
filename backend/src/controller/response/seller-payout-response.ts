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
 * This is the module page of the seller-payout-response.
 *
 * @module seller-payouts
 */

import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';

/**
 * @typedef {allOf|BaseResponse} SellerPayoutResponse
 * @property {BaseUserResponse} requestedBy.required - The corresponding user
 * @property {DineroObject} amount.required - The value of the payout
 * @property {string} startDate.required - The lower bound of the time range used for this seller payout (inclusive)
 * @property {string} endDate.required - The upper bound of the time range used for this seller payout (exclusive)
 * @property {string} reference.required - Reference of the payout
 * @property {string} reversedAt - When the payout was deleted, which reversed it - json:{"nullable":true}
 */
export interface SellerPayoutResponse extends BaseResponse {
  requestedBy: BaseUserResponse;
  amount: DineroObject;
  startDate: string;
  endDate: string;
  reference: string;
  reversedAt?: string | null;
}

/**
 * @typedef {object} PaginatedSellerPayoutResponse
 * @property {PaginationResult} _pagination.required
 * @property {Array<SellerPayoutResponse>} records.required
 */
export interface PaginatedSellerPayoutResponse {
  _pagination: PaginationResult,
  records: SellerPayoutResponse[],
}
