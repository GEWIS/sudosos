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
 * @module seller-payouts
 */

import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';
import { ReportResponse } from './report-response';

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

/**
 * @typedef {object} LinkedSalesResponse
 * @property {integer} transactionCount.required - Number of transactions with these sales
 * @property {DineroObject} totalExclVat.required - Total value of these sales, excluding VAT
 * @property {DineroObject} totalInclVat.required - Total value of these sales, including VAT
 */
export interface LinkedSalesResponse {
  transactionCount: number;
  totalExclVat: DineroObject;
  totalInclVat: DineroObject;
}

/**
 * @typedef {allOf|ReportResponse} SellerPayoutReportResponse
 * @property {LinkedSalesResponse} linkedSales.required - The sales that this payout paid out. The rest of the report covers all sales in the window, also those that are not paid out.
 */
export interface SellerPayoutReportResponse extends ReportResponse {
  linkedSales: LinkedSalesResponse;
}

/**
 * @typedef {object} SalesDayTotalResponse
 * @property {integer} transactionCount.required - Number of transactions with these sales
 * @property {DineroObject} totalInclVat.required - Total value of these sales, including VAT
 */
export interface SalesDayTotalResponse {
  transactionCount: number;
  totalInclVat: DineroObject;
}

/**
 * @typedef {object} SalesDayResponse
 * @property {string} date.required - The day in Dutch time (`YYYY-MM-DD`)
 * @property {SalesDayTotalResponse} paid.required - Sales that a seller payout already paid out
 * @property {SalesDayTotalResponse} unpaid.required - Sales that are not paid out yet
 */
export interface SalesDayResponse {
  date: string;
  paid: SalesDayTotalResponse;
  unpaid: SalesDayTotalResponse;
}

/**
 * @typedef {allOf|ReportResponse} SellerPayoutPreviewResponse
 * @property {Array<SalesDayResponse>} days.required - The days in the window with sales, oldest first
 */
export interface SellerPayoutPreviewResponse extends ReportResponse {
  days: SalesDayResponse[];
}
