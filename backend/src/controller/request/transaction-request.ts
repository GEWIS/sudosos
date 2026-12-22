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
 * This is the module page of the transaction-request.
 *
 * @module transactions
 */

import { z } from 'zod';
import { DineroObject } from '../response/dinero-object';
import RevisionRequest from './revision-request';

export const SubTransactionRowRequest = z.object({
  product: RevisionRequest.meta({ description: 'product' }),
  amount: z.int().meta({ description: 'amount of this product in subtransaction' }),
  totalPriceInclVat: DineroObject.meta({ description: 'total price of the subtransaction row' }),
}).meta({ id: 'SubTransactionRowRequest' });
export type SubTransactionRowRequest = z.infer<typeof SubTransactionRowRequest>;

export const SubTransactionRequest = z.object({
  to: z.int().meta({ description: 'to user id' }),
  container: RevisionRequest.meta({ description: 'container' }),
  subTransactionRows: z.array(SubTransactionRowRequest).meta({ description: 'subtransaction rows' }),
  totalPriceInclVat: DineroObject.meta({ description: 'total price of the subtransaction' }),
}).meta({ id: 'SubTransactionRequest' });
export type SubTransactionRequest = z.infer<typeof SubTransactionRequest>;

export const TransactionRequest = z.object({
  from: z.int().meta({ description: 'from user id' }),
  createdBy: z.int().meta({ description: 'createdBy user id' }),
  subTransactions: z.array(SubTransactionRequest).meta({ description: 'subtransactions' }),
  pointOfSale: RevisionRequest.meta({ description: 'point of sale' }),
  totalPriceInclVat: DineroObject.meta({ description: 'total price of the transaction' }),
}).meta({ id: 'TransactionRequest' });
export type TransactionRequest = z.infer<typeof TransactionRequest>;
