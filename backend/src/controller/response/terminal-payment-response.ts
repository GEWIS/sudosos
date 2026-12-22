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
 * This is the module page of the terminal payment response.
 *
 * @module stripe/terminal-payment
 */

import { z } from 'zod';
import { TerminalPaymentState } from '../../entity/transactions/terminal/terminal-payment';
import BaseResponse from './base-response';
import { DineroObject } from './dinero-object';
import { TransactionResponse } from './transaction-response';
import { TransferResponse } from './transfer-response';
import { BaseUserResponse } from './user-response';

export const TerminalPaymentResponse = BaseResponse.extend({
  transaction: TransactionResponse.optional().meta({ description: 'The created transaction when the payment is done. Undefined if cancelled.' }),
  transfer: TransferResponse.optional().meta({ description: 'The transfer belonging to this terminal payment. Undefined if not paid yet.' }),
  createdBy: BaseUserResponse.meta({ description: 'The user who created this terminal payment.' }),
  state: z.enum(TerminalPaymentState).meta({ description: 'The state of the terminal payment. One of \'created\', \'processing\', \'declined\', \'paid\' or \'cancelled\'.' }),
  amount: DineroObject.meta({ description: 'The total amount to be paid' }),
}).meta({ id: 'TerminalPaymentResponse' });
export type TerminalPaymentResponse = z.infer<typeof TerminalPaymentResponse>;
