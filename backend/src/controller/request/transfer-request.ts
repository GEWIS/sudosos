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
 * This is the module page of the transfer-request.
 *
 * @module transfers
 */

import { z } from 'zod';
import { DineroObject } from '../response/dinero-object';

const TransferRequest = z.object({
  createdAt: z.string().optional().meta({ description: 'Date on which the transfer should be created. Must not be in the future; defaults to now.' }),
  description: z.string().meta({ description: 'Description of the transfer. Must not be blank; at most 255 characters after trimming.' }),
  amount: DineroObject.meta({ description: 'Amount of money being transferred.' }),
  fromId: z.int().nullable().optional().meta({ description: 'from which user the money is being transferred.' }),
  toId: z.int().nullable().optional().meta({ description: 'to which user the money is being transferred.' }),
  vatId: z.int().optional().meta({ description: 'The vat group id for the transfer.' }),
}).meta({ id: 'TransferRequest' });
type TransferRequest = z.infer<typeof TransferRequest>;

export default TransferRequest;
