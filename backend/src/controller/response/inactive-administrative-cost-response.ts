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

import { z } from 'zod';
import BaseResponse from './base-response';
import { BaseUserResponse } from './user-response';
import { TransferResponse } from './transfer-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';

export const BaseInactiveAdministrativeCostResponse = BaseResponse.extend({
  from: BaseUserResponse.meta({ description: 'The person from whom inactive administrative costs were transferred.' }),
  amount: DineroObject.meta({ description: 'The amount which was deducted from the users account.' }),
}).meta({ id: 'BaseInactiveAdministrativeCostResponse' });
export type BaseInactiveAdministrativeCostResponse = z.infer<typeof BaseInactiveAdministrativeCostResponse>;

export const InactiveAdministrativeCostResponse = BaseInactiveAdministrativeCostResponse.extend({
  transfer: z.lazy((): z.ZodType<TransferResponse> => TransferResponse).meta({ description: 'The transfer linked to the inactive administrative cost' }),
}).meta({ id: 'InactiveAdministrativeCostResponse' });
export type InactiveAdministrativeCostResponse = z.infer<typeof InactiveAdministrativeCostResponse>;

export const UserToInactiveAdministrativeCostResponse = BaseUserResponse.extend({
}).meta({ id: 'UserToInactiveAdministrativeCostResponse' });
export type UserToInactiveAdministrativeCostResponse = z.infer<typeof UserToInactiveAdministrativeCostResponse>;

export const PaginatedUserToInactiveAdministrativeCostResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(UserToInactiveAdministrativeCostResponse).meta({ description: 'Returned eligible users' }),
}).meta({ id: 'PaginatedUserToInactiveAdministrativeCostResponse' });
export type PaginatedUserToInactiveAdministrativeCostResponse = z.infer<typeof PaginatedUserToInactiveAdministrativeCostResponse>;

export const PaginatedInactiveAdministrativeCostResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(InactiveAdministrativeCostResponse).meta({ description: 'Returned InactiveAdministrativeCost' }),
}).meta({ id: 'PaginatedInactiveAdministrativeCostResponse' });
export type PaginatedInactiveAdministrativeCostResponse = z.infer<typeof PaginatedInactiveAdministrativeCostResponse>;

export const InactiveAdministrativeCostReportResponse = z.object({
  fromDate: z.string().meta({ description: 'The start date of the report (ISO string)' }),
  toDate: z.string().meta({ description: 'The end date of the report (ISO string)' }),
  totalAmountInclVat: DineroObject.meta({ description: 'Total amount including VAT' }),
  totalAmountExclVat: DineroObject.meta({ description: 'Total amount excluding VAT' }),
  vatAmount: DineroObject.meta({ description: 'VAT amount' }),
  vatPercentage: z.number().meta({ description: 'VAT percentage' }),
  count: z.number().meta({ description: 'Number of inactive administrative costs transactions in the report' }),
}).meta({ id: 'InactiveAdministrativeCostReportResponse' });
export type InactiveAdministrativeCostReportResponse = z.infer<typeof InactiveAdministrativeCostReportResponse>;
