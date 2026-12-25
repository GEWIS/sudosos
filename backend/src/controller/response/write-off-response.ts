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
 * @module write-offs
 */

import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { TransferResponse } from './transfer-response';
import BaseResponse from './base-response';
import { PaginationResult } from '../../helpers/pagination';

/**
 * @typedef {allOf|BaseResponse} BaseWriteOffResponse
 * @property {BaseUserResponse} to.required - The person who has write-off
 * @property {DineroObject} amount.required - The amount of the write-off
 */
export interface BaseWriteOffResponse extends BaseResponse {
  to: BaseUserResponse
  amount: DineroObject
}

/**
 * @typedef {allOf|BaseWriteOffResponse} WriteOffResponse
 * @property {TransferResponse} transfer - The transfer that credits the debt, or null for an old write-off that failed halfway - json:{"nullable":true}
 */
export interface WriteOffResponse extends BaseWriteOffResponse {
  transfer: TransferResponse | null
}

/**
 * @typedef {object} PaginatedWriteOffResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<WriteOffResponse>} records.required - Returned write-offs
 */
export interface PaginatedWriteOffResponse {
  _pagination: PaginationResult,
  records: WriteOffResponse[],
}
