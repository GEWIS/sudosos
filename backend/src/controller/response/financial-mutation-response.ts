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
 * @hidden
 * @module
 */

import { z } from 'zod';
import { PaginationResult } from '../../helpers/pagination';
import { TransferResponse } from './transfer-response';
import { BaseTransactionResponse } from './transaction-response';
import { nullable } from '../../openapi/nullable';

export const FinancialMutationResponse = z.object({
  type: z.enum(['transfer', 'transaction']).meta({ description: 'Type of mutation (\'transfer\' or \'transaction\')' }),
  mutation: z.xor([TransferResponse, BaseTransactionResponse]).meta({ description: 'Details of mutation, this can be either of type TransferResponse or BaseTransactionResponse' }),
}).meta({ id: 'FinancialMutationResponse' });
export type FinancialMutationResponse = z.infer<typeof FinancialMutationResponse>;

export const FinancialMutationPaginationResult = PaginationResult.extend({
  nextCursor: nullable(z.string()).meta({ description: 'Pass as `cursor` to get the next page; null on the last page' }),
}).meta({ id: 'FinancialMutationPaginationResult' });
export type FinancialMutationPaginationResult = z.infer<typeof FinancialMutationPaginationResult>;

export const PaginatedFinancialMutationResponse = z.object({
  _pagination: FinancialMutationPaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(FinancialMutationResponse).meta({ description: 'Returned mutations' }),
}).meta({ id: 'PaginatedFinancialMutationResponse' });
export type PaginatedFinancialMutationResponse = z.infer<typeof PaginatedFinancialMutationResponse>;
