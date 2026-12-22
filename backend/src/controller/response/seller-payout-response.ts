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
 * This is the module page of the seller-payout-response.
 *
 * @module seller-payouts
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';

export const SellerPayoutResponse = BaseResponse.extend({
  requestedBy: BaseUserResponse.meta({ description: 'The corresponding user' }),
  amount: DineroObject.meta({ description: 'The value of the payout' }),
  startDate: z.string().meta({ description: 'The lower bound of the time range used for this seller payout (inclusive)' }),
  endDate: z.string().meta({ description: 'The upper bound of the time range used for this seller payout (exclusive)' }),
  reference: z.string().meta({ description: 'Reference of the payout' }),
}).meta({ id: 'SellerPayoutResponse' });
export type SellerPayoutResponse = z.infer<typeof SellerPayoutResponse>;

export const PaginatedSellerPayoutResponse = z.object({
  _pagination: PaginationResult,
  records: z.array(SellerPayoutResponse),
}).meta({ id: 'PaginatedSellerPayoutResponse' });
export type PaginatedSellerPayoutResponse = z.infer<typeof PaginatedSellerPayoutResponse>;
