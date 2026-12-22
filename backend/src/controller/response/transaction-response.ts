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
 * This is the module page of the transaction-response.
 *
 * @module transactions
 */

import { z } from 'zod';
import { DineroObject } from './dinero-object';
import BaseResponse from './base-response';
import { BasePointOfSaleResponse } from './point-of-sale-response';
import { BaseContainerResponse } from './container-response';
import { BaseProductResponse } from './product-response';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';
import { nullable } from '../../openapi/nullable';

export const BaseTransactionResponse = BaseResponse.extend({
  from: BaseUserResponse.meta({ description: 'The account from which the transaction is subtracted.' }),
  createdBy: BaseUserResponse.optional().meta({ description: 'The user that created the transaction, if not same as \'from\'..' }),
  pointOfSale: BasePointOfSaleResponse.meta({ description: 'The POS at which this transaction has been created' }),
  value: DineroObject.meta({ description: 'Total sum of subtransactions' }),
  paidByTerminal: z.boolean().meta({ description: 'Whether this transaction was paid with a card terminal. Such transactions cannot be edited or deleted.' }),
}).meta({ id: 'BaseTransactionResponse' });
export type BaseTransactionResponse = z.infer<typeof BaseTransactionResponse>;

export const SubTransactionRowResponse = BaseResponse.extend({
  product: BaseProductResponse.meta({ description: 'The product that has been bought' }),
  amount: z.number().meta({ description: 'The amount that has been bought' }),
  totalPriceInclVat: DineroObject.meta({ description: 'The cost of the sub transaction row' }),
  invoiceId: nullable(z.int()).meta({ description: 'The invoice this row is on, or null' }),
}).meta({ id: 'SubTransactionRowResponse' });
export type SubTransactionRowResponse = z.infer<typeof SubTransactionRowResponse>;

export const SubTransactionResponse = BaseResponse.extend({
  to: BaseUserResponse.meta({ description: 'The account that the transaction is added to.' }),
  container: BaseContainerResponse.meta({ description: 'The container from which all products in the SubTransactionRows are bought' }),
  subTransactionRows: z.array(SubTransactionRowResponse).meta({ description: 'The rows of this SubTransaction' }),
  totalPriceInclVat: DineroObject.meta({ description: 'The total cost of the sub transaction' }),
}).meta({ id: 'SubTransactionResponse' });
export type SubTransactionResponse = z.infer<typeof SubTransactionResponse>;

export const TransactionResponse = BaseResponse.extend({
  from: BaseUserResponse.meta({ description: 'The account from which the transaction is subtracted.' }),
  createdBy: BaseUserResponse.optional().meta({ description: 'The user that created the transaction, if not same as \'from\'.' }),
  subTransactions: z.array(SubTransactionResponse).meta({ description: 'The subtransactions belonging to this transaction.' }),
  pointOfSale: BasePointOfSaleResponse.meta({ description: 'The POS at which this transaction has been created' }),
  totalPriceInclVat: DineroObject.meta({ description: 'The total cost of the transaction' }),
  paidByTerminal: z.boolean().meta({ description: 'Whether this transaction was paid with a card terminal. Such transactions cannot be edited or deleted.' }),
}).meta({ id: 'TransactionResponse' });
export type TransactionResponse = z.infer<typeof TransactionResponse>;

export const PaginatedBaseTransactionResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BaseTransactionResponse).meta({ description: 'Returned banners' }),
}).meta({ id: 'PaginatedBaseTransactionResponse' });
export type PaginatedBaseTransactionResponse = z.infer<typeof PaginatedBaseTransactionResponse>;

export const PaginatedTransactionResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(TransactionResponse).meta({ description: 'Returned transactions' }),
}).meta({ id: 'PaginatedTransactionResponse' });
export type PaginatedTransactionResponse = z.infer<typeof PaginatedTransactionResponse>;
