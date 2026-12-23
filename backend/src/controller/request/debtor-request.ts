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
 * This is the module page of the debtor-request.
 *
 * @module debtors
 */

import { DineroObject } from '../response/dinero-object';

/**
 * @typedef {object} HandoutFinesRequest
 * @property {Array<integer>} userIds.required - Users to fine or to warn. Users who are not eligible are skipped.
 * @property {string} referenceDate.required - Reference date to calculate the balance and thus the height of the fine for.
 */
export interface HandoutFinesRequest {
  userIds: number[];
  referenceDate: string;
}

/**
 * @typedef {object} NotifyDebtRequest
 * @property {Array<integer>} userIds.required - Users to remind of their negative balance.
 * Users who are no longer in debt are skipped.
 */
export interface NotifyDebtRequest {
  userIds: number[];
}

/**
 * The total request and all its fields are optional for backwards compatibility's sake.
 * If this request object is extended, it is probably best to make everything required
 * and remove the backwards compatibility, as the frontend will (and should) already use
 * this new object. See https://github.com/GEWIS/sudosos-backend/pull/344
 *
 * @typedef {object} WaiveFinesRequest
 * @property {DineroObject} amount - The amount of fines that have to be
 * waived. Cannot be negative or more than the total amount of unpaid fines.
 */
export interface WaiveFinesRequest {
  /**
   * The amount of fines that have to be waived. Cannot be
   * negative or more than the total amount of unpaid fines.
   */
  amount?: DineroObject;
}

/**
 * @typedef {object} CreateFineReportRequest
 * @property {string} fromDate.required - Start date of the report, inclusive
 * @property {string} toDate.required - End date of the report, exclusive
 * @property {string} reference.required - Reference text printed on the report
 */
export interface CreateFineReportRequest {
  fromDate: string;
  toDate: string;
  reference: string;
}

/**
 * @typedef {object} UpdateFineReportRequest
 * @property {string} reference.required - New reference text printed on the report
 */
export interface UpdateFineReportRequest {
  reference: string;
}
