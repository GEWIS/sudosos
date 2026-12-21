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

export function parseGetTransferFilters(req: RequestWithToken): TransferFilterParameters {
  const { category } = req.query;
  if (category !== undefined && !Object.values(TransferCategory).includes(category as TransferCategory)) {
    throw new InvalidInputError(`Invalid category '${category}'. Must be one of: ${Object.values(TransferCategory).join(', ')}`);
  }
  return {
    id: asNumber(req.query.id),
    fromId: asNumber(req.query.fromId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    category: category as TransferCategory | undefined,
  };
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
  const { category } = req.query;
  if (category !== undefined && !Object.values(TransferCategory).includes(category as TransferCategory)) {
    throw new InvalidInputError(`Invalid category '${category}'. Must be one of: ${Object.values(TransferCategory).join(', ')}`);
  }
  return {
    fromId: asNumber(req.query.fromId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    category: category as TransferCategory | undefined,
  };
}
