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
 * This is the module page of the balance-response.
 *
 * @module balance
 */

import { z } from 'zod';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';
import { BaseUserResponse } from './user-response';
import { UserType } from '../../entity/user/user';

const BalanceResponse = BaseUserResponse.extend({
  type: z.enum(UserType).meta({ description: 'The user\'s type' }),
  date: z.string().meta({ description: 'Date at which this user had this balance' }),
  amount: DineroObject.meta({ description: 'The amount of balance this user has' }),
  fine: DineroObject.nullable().optional().meta({ description: 'The amount of fines this user has at the current point in time, aka "now" (if any). Should be ignored if date is not now.' }),
  fineWaived: DineroObject.nullable().optional().meta({ description: 'The amount of fines that have been waived. Should be subtracted from the "fine" property to calculate the actual amount of fines the user has. Only represents the current point in time, aka "now" (if any). Should be ignored if date is not now.' }),
  fineSince: z.string().nullable().optional().meta({ description: 'Timestamp of the first fine' }),
  nrFines: z.int().meta({ description: 'The number of fines this user has received. 0 if no unpaid fines.' }),
  lastTransactionId: z.number().meta({ description: 'The ID of the last transaction that was present when the balance was cached. -1 if the user has not made any transactions' }),
  lastTransactionDate: z.string().nullable().optional().meta({ description: 'The timestamp of this user\'s last transaction. NULL if this user has not made any transactions' }),
  lastTransferId: z.number().meta({ description: 'The ID of the last transfer that was present when the balance was cached. -1 if the user has not made any transfers' }),
  memberId: z.int().nullable().optional().meta({ description: 'The external member ID of the user (e.g., GEWIS member ID), if any' }),
}).meta({ id: 'BalanceResponse' });
type BalanceResponse = z.infer<typeof BalanceResponse>;

export default BalanceResponse;

export const UserTypeTotalBalanceResponse = z.object({
  userType: z.enum(UserType).meta({ description: 'The user type' }),
  totalPositive: DineroObject.meta({ description: 'The total amount of positive balance for this user type' }),
  totalNegative: DineroObject.meta({ description: 'The total amount of negative balance for this uer type' }),
}).meta({ id: 'UserTypeTotalBalanceResponse' });
export type UserTypeTotalBalanceResponse = z.infer<typeof UserTypeTotalBalanceResponse>;

export const TotalBalanceResponse = z.object({
  date: z.string().meta({ description: 'Date at which this total balance was calculated' }),
  totalPositive: DineroObject.meta({ description: 'The total amount of positive balance in SudoSOS' }),
  totalNegative: DineroObject.meta({ description: 'The total amount of negative balance in SudoSOS' }),
  userTypeBalances: z.array(UserTypeTotalBalanceResponse).meta({ description: 'The total balances for the different user types' }),
}).meta({ id: 'TotalBalanceResponse' });
export type TotalBalanceResponse = z.infer<typeof TotalBalanceResponse>;

export const PaginatedBalanceResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BalanceResponse).meta({ description: 'Returned balance responses' }),
}).meta({ id: 'PaginatedBalanceResponse' });
export type PaginatedBalanceResponse = z.infer<typeof PaginatedBalanceResponse>;
