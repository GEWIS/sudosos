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
 * This is the module page of the write-off-response.
 *
 * @module write-offs
 */

import { z } from 'zod';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { TransferResponse } from './transfer-response';
import BaseResponse from './base-response';
import { PaginationResult } from '../../helpers/pagination';

export const BaseWriteOffResponse = BaseResponse.extend({
  to: BaseUserResponse.meta({ description: 'The person who has write-off' }),
  amount: DineroObject.meta({ description: 'The amount of the write-off' }),
}).meta({ id: 'BaseWriteOffResponse' });
export type BaseWriteOffResponse = z.infer<typeof BaseWriteOffResponse>;

export const WriteOffResponse = BaseWriteOffResponse.extend({
  transfer: z.lazy((): z.ZodType<TransferResponse> => TransferResponse).meta({ description: 'The transfer linked to the write-off' }),
}).meta({ id: 'WriteOffResponse' });
export type WriteOffResponse = z.infer<typeof WriteOffResponse>;

export const PaginatedWriteOffResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(WriteOffResponse).meta({ description: 'Returned write-offs' }),
}).meta({ id: 'PaginatedWriteOffResponse' });
export type PaginatedWriteOffResponse = z.infer<typeof PaginatedWriteOffResponse>;
