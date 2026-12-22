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
 * This is the module page of the debtor-request.
 *
 * @module debtors
 */

import { z } from 'zod';
import { DineroObject } from '../response/dinero-object';

export const HandoutFinesRequest = z.object({
  userIds: z.array(z.int()).meta({ description: 'Users to fine. If a user is not eligible for a fine, a fine of 0,00 will be handed out.' }),
  referenceDate: z.string().meta({ description: 'Reference date to calculate the balance and thus the height of the fine for.' }),
}).meta({ id: 'HandoutFinesRequest' });
export type HandoutFinesRequest = z.infer<typeof HandoutFinesRequest>;

export const NotifyDebtRequest = z.object({
  userIds: z.array(z.int()).meta({ description: 'Users to remind of their negative balance. Users who are no longer in debt are skipped.' }),
}).meta({ id: 'NotifyDebtRequest' });
export type NotifyDebtRequest = z.infer<typeof NotifyDebtRequest>;

export const WaiveFinesRequest = z.object({
  amount: DineroObject.optional().meta({ description: 'The amount of fines that have to be waived. Cannot be negative or more than the total amount of unpaid fines.' }),
}).meta({ id: 'WaiveFinesRequest', description: 'The total request and all its fields are optional for backwards compatibility\'s sake. If this request object is extended, it is probably best to make everything required and remove the backwards compatibility, as the frontend will (and should) already use this new object. See https://github.com/GEWIS/sudosos-backend/pull/344' });
export type WaiveFinesRequest = z.infer<typeof WaiveFinesRequest>;
