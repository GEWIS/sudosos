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
 * This is the module page of the transfer-filters.
 *
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asDate, asNumber } from '../../../helpers/validators';
import { InvalidInputError } from '../../../errors';
import { TransferCategory } from '../../../entity/transactions/transfer';
import {
  TransferAggregateFilterParameters, TransferFilterParameters,
} from '../../../service/transfer-service';

function asTransferCategory(input: unknown): TransferCategory | undefined {
  if (input === undefined) return undefined;
  if (!Object.values(TransferCategory).includes(input as TransferCategory)) {
    throw new InvalidInputError(`Invalid category '${input}'. Must be one of: ${Object.values(TransferCategory).join(', ')}`);
  }
  return input as TransferCategory;
}

export function parseGetTransferSummaryFilters(req: RequestWithToken): Omit<TransferAggregateFilterParameters, 'category'> {
  return {
    fromId: asNumber(req.query.fromId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
  };
}

export function parseGetTransferAggregateFilters(req: RequestWithToken): TransferAggregateFilterParameters {
  return {
    category: asTransferCategory(req.query.category),
    ...parseGetTransferSummaryFilters(req),
  };
}

export function parseGetTransferFilters(req: RequestWithToken): TransferFilterParameters {
  return {
    ...parseGetTransferAggregateFilters(req),
    id: asNumber(req.query.id),
  };
}
