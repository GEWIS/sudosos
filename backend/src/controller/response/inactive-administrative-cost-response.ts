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

import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { TransferResponse } from './transfer-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';

/**
 * @typedef {allOf|BaseResponse} BaseInactiveAdministrativeCostResponse
 * @property {BaseUserResponse} from.required - The person from whom inactive administrative costs were transferred.
 * @property {DineroObject} amount.required - The amount which was deducted from the users account.
 * @property {boolean} reported.required - Whether the cost is covered by a stored report
 */
export interface BaseInactiveAdministrativeCostResponse extends BaseResponse {
  from: BaseUserResponse,
  amount: DineroObject,
  reported: boolean,
}

/**
 * @typedef {allOf|BaseInactiveAdministrativeCostResponse} InactiveAdministrativeCostResponse
 * @property {TransferResponse} transfer.required - The transfer linked to the inactive administrative cost
 */
export interface InactiveAdministrativeCostResponse extends BaseInactiveAdministrativeCostResponse {
  transfer: TransferResponse,
}

/**
 * @typedef {allOf|BaseUserResponse} UserToInactiveAdministrativeCostResponse
 * @property {DineroObject} balance.required - The current balance of the user
 * @property {string} lastActivityAt.required - The date of the user's last transfer or transaction (ISO string)
 * @property {DineroObject} chargeAmount.required - What a charge would deduct now: the configured fee, or the balance when that is lower
 */
export interface UserToInactiveAdministrativeCostResponse extends BaseUserResponse {
  balance: DineroObject;
  lastActivityAt: string;
  chargeAmount: DineroObject;
}

/**
 * @typedef {object} PaginatedUserToInactiveAdministrativeCostResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<UserToInactiveAdministrativeCostResponse>} records.required - Returned eligible users
 * @property {DineroObject} administrativeCostValue.required - The configured fee per user. A user with a lower balance is charged that balance instead.
 */
export interface PaginatedUserToInactiveAdministrativeCostResponse {
  _pagination: PaginationResult,
  records: UserToInactiveAdministrativeCostResponse[]
  administrativeCostValue: DineroObject,
}

/**
 * @typedef {object} PaginatedInactiveAdministrativeCostResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<InactiveAdministrativeCostResponse>} records.required - Returned InactiveAdministrativeCost
 */
export interface PaginatedInactiveAdministrativeCostResponse {
  _pagination: PaginationResult,
  records: InactiveAdministrativeCostResponse[]
}

/**
 * @typedef {object} InactiveAdministrativeCostReportPreviewResponse
 * @property {string} fromDate.required - The start date of the report (ISO string)
 * @property {string} toDate.required - The end date of the report (ISO string)
 * @property {DineroObject} totalAmountInclVat.required - Total amount including VAT
 * @property {DineroObject} totalAmountExclVat.required - Total amount excluding VAT
 * @property {DineroObject} vatAmount.required - VAT amount
 * @property {number} vatPercentage.required - VAT percentage
 * @property {number} count.required - Number of inactive administrative costs transactions in the report
 */
export interface InactiveAdministrativeCostReportPreviewResponse {
  fromDate: string;
  toDate: string;
  totalAmountInclVat: DineroObject;
  totalAmountExclVat: DineroObject;
  vatAmount: DineroObject;
  vatPercentage: number;
  count: number;
}

/**
 * @typedef {allOf|BaseResponse} InactiveAdministrativeCostReportResponse
 * @property {string} fromDate.required - The start date of the report (ISO string)
 * @property {string} toDate.required - The end date of the report (ISO string)
 * @property {string} reference.required - Reference text of the report
 * @property {BaseUserResponse} createdBy.required - User that created the report
 * @property {DineroObject} totalAmountInclVat.required - Total amount including VAT
 * @property {DineroObject} totalAmountExclVat.required - Total amount excluding VAT
 * @property {DineroObject} vatAmount.required - VAT amount
 * @property {number} vatPercentage.required - VAT percentage
 * @property {number} count.required - Number of inactive administrative costs transactions in the report
 * @property {string} cancelledAt - When the report was deleted, which cancelled it - json:{"nullable":true}
 */
export interface InactiveAdministrativeCostReportResponse extends BaseResponse {
  fromDate: string;
  toDate: string;
  reference: string;
  createdBy: BaseUserResponse;
  totalAmountInclVat: DineroObject;
  totalAmountExclVat: DineroObject;
  vatAmount: DineroObject;
  vatPercentage: number;
  count: number;
  cancelledAt?: string | null;
}

/**
 * @typedef {object} PaginatedInactiveAdministrativeCostReportResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<InactiveAdministrativeCostReportResponse>} records.required - Returned inactive administrative cost reports
 */
export interface PaginatedInactiveAdministrativeCostReportResponse {
  _pagination: PaginationResult;
  records: InactiveAdministrativeCostReportResponse[];
}