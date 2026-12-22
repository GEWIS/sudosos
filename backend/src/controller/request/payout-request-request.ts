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
 * This is the module page of the payout-request-request.
 *
 * @module payout-requests
 */

import { z } from 'zod';
import { DineroObject } from '../response/dinero-object';

const PayoutRequestRequest = z.object({
  amount: DineroObject.meta({ description: 'The requested amount to be paid out' }),
  bankAccountNumber: z.string().meta({ description: 'The bank account number to transfer the money to' }),
  bankAccountName: z.string().meta({ description: 'The name of the owner of the bank account' }),
  forId: z.int().meta({ description: 'The ID of the user who requested the payout' }),
}).meta({ id: 'PayoutRequestRequest' });
type PayoutRequestRequest = z.infer<typeof PayoutRequestRequest>;

export default PayoutRequestRequest;
