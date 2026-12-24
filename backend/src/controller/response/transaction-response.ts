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
 * @module transactions
 */

import { DineroObject } from './dinero-object';
import BaseResponse from './base-response';
import { BasePointOfSaleResponse } from './point-of-sale-response';
import { BaseContainerResponse } from './container-response';
import { BaseProductResponse } from './product-response';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';

/**
 * @typedef {allOf|BaseResponse} BaseTransactionResponse
 * @property {integer} version.required - The stored version, incremented on every correction.
 * @property {BaseUserResponse} from.required - The account from which the transaction
 * is subtracted.
 * @property {BaseUserResponse} createdBy - The user that created the transaction, if not
 * same as 'from'..
 * @property {BasePointOfSaleResponse} pointOfSale.required - The POS at which this transaction
 * has been created
 * @property {DineroObject} value.required - Total sum of subtransactions
 * @property {boolean} paidByTerminal.required - Whether this transaction was paid with a
 * card terminal. Such transactions cannot be edited or deleted.
 * @property {Array<SubTransactionResponse>} subTransactions - The subtransactions belonging
 * to this transaction. Only present when `includeProducts` is true.
 */
export interface BaseTransactionResponse extends BaseResponse {
  version: number,
  from: BaseUserResponse,
  createdBy?: BaseUserResponse,
  pointOfSale: BasePointOfSaleResponse,
  value: DineroObject,
  paidByTerminal: boolean,
  subTransactions?: SubTransactionResponse[],
}

/**
 * @typedef {allOf|BaseResponse} TransactionResponse
 * @property {integer} version.required - The stored version, incremented on every correction.
 * @property {BaseUserResponse} from.required - The account from which the transaction
 * is subtracted.
 * @property {BaseUserResponse} createdBy - The user that created the transaction, if not
 * same as 'from'.
 * @property {Array<SubTransactionResponse>} subTransactions.required - The subtransactions
 * belonging to this transaction.
 * @property {BasePointOfSaleResponse} pointOfSale.required - The POS at which this transaction
 * has been created
 * @property {DineroObject} totalPriceInclVat.required - The total cost of the
 * transaction
 * @property {boolean} paidByTerminal.required - Whether this transaction was paid with a
 * card terminal. Such transactions cannot be edited or deleted.
 */
export interface TransactionResponse extends BaseResponse {
  version: number,
  from: BaseUserResponse,
  createdBy?: BaseUserResponse,
  subTransactions: SubTransactionResponse[],
  pointOfSale: BasePointOfSaleResponse,
  totalPriceInclVat: DineroObject,
  paidByTerminal: boolean,
}

/**
 * Payload of the `transaction:deleted` WebSocket event. Its version is one higher than
 * the last stored version of the deleted transaction.
 */
export interface TransactionDeletedResponse {
  id: number,
  version: number,
  pointOfSale: { id: number },
  from: { id: number },
}

/**
 * Payload of the `transaction:reassigned` WebSocket event, sent only to the previous
 * buyer's room when a correction moves the transaction to another buyer.
 */
export interface TransactionReassignedResponse {
  id: number,
  version: number,
  from: { id: number },
}

/**
 * @typedef {allOf|BaseResponse} SubTransactionResponse
 * @property {BaseUserResponse} to.required - The account that the transaction is added to.
 * @property {BaseContainerResponse} container.required - The container from which all
 * products in the SubTransactionRows are bought
 * @property {Array<SubTransactionRowResponse>} subTransactionRows.required - The rows of this
 *     SubTransaction
 * @property {DineroObject} totalPriceInclVat.required - The total cost of the sub
 *     transaction
 */
export interface SubTransactionResponse extends BaseResponse {
  to: BaseUserResponse,
  container: BaseContainerResponse,
  subTransactionRows: SubTransactionRowResponse[],
  totalPriceInclVat: DineroObject,
}

/**
 * @typedef {allOf|BaseResponse} SubTransactionRowResponse
 * @property {BaseProductResponse} product.required - The product that has been bought
 * @property {number} amount.required - The amount that has been bought
 * @property {DineroObject} totalPriceInclVat.required - The cost of the
 *     sub transaction row
 * @property {integer} invoiceId.required - The invoice this row is on, or null - json:{"nullable":true}
 */
export interface SubTransactionRowResponse extends BaseResponse {
  product: BaseProductResponse,
  amount: number,
  totalPriceInclVat: DineroObject,
  invoiceId: number | null,
}

/**
 * @typedef {object} PaginatedBaseTransactionResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<BaseTransactionResponse>} records.required - Returned banners
 */
export interface PaginatedBaseTransactionResponse {
  _pagination: PaginationResult,
  records: BaseTransactionResponse[],
}

/**
 * @typedef {object} PaginatedTransactionResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<TransactionResponse>} records.required - Returned transactions
 */
export interface PaginatedTransactionResponse {
  _pagination: PaginationResult,
  records: TransactionResponse[],
}
