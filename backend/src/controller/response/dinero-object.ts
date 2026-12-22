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
 * This is the module page of the dinero-object.
 *
 * @module helpers/dinero
 */

import type { Currency } from 'dinero.js';
import { z } from 'zod';

export const DineroObject = z.object({
  amount: z.int().meta({ description: 'The amount of money as integer in the given precision.' }),
  precision: z.int().meta({ description: 'The precision of the amount, in decimal places.' }),
  currency: z.string().meta({ description: 'The ISO 4217 currency code.' }) as z.ZodType<Currency>,
}).meta({ id: 'DineroObject' });
export type DineroObject = z.infer<typeof DineroObject>;
