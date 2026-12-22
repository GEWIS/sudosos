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
 * This is the module page of the payout-request-response.
 *
 * @module payout-requests
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { PayoutRequestState } from '../../entity/transactions/payout/payout-request-status';
import { PaginationResult } from '../../helpers/pagination';

export const BasePayoutRequestResponse = BaseResponse.extend({
  requestedBy: BaseUserResponse.meta({ description: 'The user that requested a payout' }),
  approvedBy: BaseUserResponse.optional().meta({ description: 'The user that potentially approved the payout request' }),
  amount: DineroObject.meta({ description: 'The amount requested to be paid out' }),
  status: z.enum(PayoutRequestState).optional().meta({ description: 'The current status of the payout request' }),
  pdf: z.string().optional().meta({ description: 'The PDF of the payout request' }),
}).meta({ id: 'BasePayoutRequestResponse' });
export type BasePayoutRequestResponse = z.infer<typeof BasePayoutRequestResponse>;

export const PayoutRequestStatusResponse = BaseResponse.extend({
  state: z.enum(PayoutRequestState).meta({ description: 'The state of this status change' }),
}).meta({ id: 'PayoutRequestStatusResponse' });
export type PayoutRequestStatusResponse = z.infer<typeof PayoutRequestStatusResponse>;

export const PayoutRequestResponse = BasePayoutRequestResponse.extend({
  statuses: z.array(PayoutRequestStatusResponse).meta({ description: 'Statuses of this payout response over time' }),
  bankAccountNumber: z.string().meta({ description: 'Bank account number' }),
  bankAccountName: z.string().meta({ description: 'Name of the account owner' }),
}).meta({ id: 'PayoutRequestResponse' });
export type PayoutRequestResponse = z.infer<typeof PayoutRequestResponse>;

export const PaginatedBasePayoutRequestResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BasePayoutRequestResponse).meta({ description: 'Returned payout requests' }),
}).meta({ id: 'PaginatedBasePayoutRequestResponse' });
export type PaginatedBasePayoutRequestResponse = z.infer<typeof PaginatedBasePayoutRequestResponse>;
