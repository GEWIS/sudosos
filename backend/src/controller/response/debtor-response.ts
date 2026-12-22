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
 * This is the module page of the debtor-response.
 *
 * @module debtors
 */

import { z } from 'zod';
import { DineroObject } from './dinero-object';
import BaseResponse from './base-response';
import { PaginationResult } from '../../helpers/pagination';
import { BaseUserResponse } from './user-response';
import BalanceResponse from './balance-response';

export const UserToFineResponse = z.object({
  id: z.int().meta({ description: 'User ID' }),
  fineAmount: DineroObject.meta({ description: 'Amount to fine' }),
  balances: z.array(BalanceResponse).meta({ description: 'Balances at the given reference dates' }),
}).meta({ id: 'UserToFineResponse' });
export type UserToFineResponse = z.infer<typeof UserToFineResponse>;

export const FineReportResponse = z.object({
  fromDate: z.string().meta({ description: 'From date of the report' }),
  toDate: z.string().meta({ description: 'To date of the report' }),
  count: z.number().meta({ description: 'Number of fines' }),
  handedOut: DineroObject.meta({ description: 'Amount of fines handed out' }),
  waivedCount: z.number().meta({ description: 'Number of fines waived' }),
  waived: DineroObject.meta({ description: 'Amount of fines waived' }),
}).meta({ id: 'FineReportResponse' });
export type FineReportResponse = z.infer<typeof FineReportResponse>;

export const FineResponse = BaseResponse.extend({
  amount: DineroObject.meta({ description: 'Fine amount' }),
  user: BaseUserResponse.meta({ description: 'User that got the fine' }),
  fineHandoutEventId: z.int().optional().meta({ description: 'ID of the fine handout round that created this fine' }),
  referenceDate: z.string().optional().meta({ description: 'Reference date of the fine handout round' }),
  referenceBalance: DineroObject.optional().meta({ description: 'The user\'s balance on the reference date, which determined the fine. Absent for older fines whose balance is unknown.' }),
}).meta({ id: 'FineResponse' });
export type FineResponse = z.infer<typeof FineResponse>;

export const BaseFineHandoutEventResponse = BaseResponse.extend({
  referenceDate: z.string().meta({ description: 'Reference date of fines' }),
  createdBy: BaseUserResponse.optional().meta({ description: 'User that handed out the fines' }),
  count: z.number().meta({ description: 'The amount of fines that were handed out' }),
}).meta({ id: 'BaseFineHandoutEventResponse' });
export type BaseFineHandoutEventResponse = z.infer<typeof BaseFineHandoutEventResponse>;

export const FineHandoutEventResponse = BaseFineHandoutEventResponse.extend({
  fines: z.array(FineResponse).meta({ description: 'Fines that have been handed out' }),
}).meta({ id: 'FineHandoutEventResponse' });
export type FineHandoutEventResponse = z.infer<typeof FineHandoutEventResponse>;

export const PaginatedFineHandoutEventResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BaseFineHandoutEventResponse).meta({ description: 'Returned fine handout events' }),
}).meta({ id: 'PaginatedFineHandoutEventResponse' });
export type PaginatedFineHandoutEventResponse = z.infer<typeof PaginatedFineHandoutEventResponse>;

export const PaginatedUserToFineResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(UserToFineResponse).meta({ description: 'Returned eligible fines' }),
}).meta({ id: 'PaginatedUserToFineResponse' });
export type PaginatedUserToFineResponse = z.infer<typeof PaginatedUserToFineResponse>;

export const UserFineGroupResponse = z.object({
  fines: z.array(FineResponse).meta({ description: 'Fines that have been handed out' }),
}).meta({ id: 'UserFineGroupResponse' });
export type UserFineGroupResponse = z.infer<typeof UserFineGroupResponse>;
