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
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asDate } from '../../../helpers/validators';
import { InvalidInputError } from '../../../errors';
import QueryFilter from '../../../helpers/query-filter';
import { PayoutRequestState } from '../../../entity/transactions/payout/payout-request-status';
import { PayoutRequestFilters } from '../../../service/payout-request-service';

/**
 * Parses the `status` query parameter, which may be repeated.
 * @returns `undefined` if no status is given.
 * @throws InvalidInputError when a value is not a payout request state.
 */
export function parsePayoutRequestStatuses(req: RequestWithToken): PayoutRequestState[] | undefined {
  if (req.query.status == null) return undefined;

  const states = Object.values(PayoutRequestState);
  const parsedStatus = [req.query.status].flat() as PayoutRequestState[];
  parsedStatus.forEach((status) => {
    if (!states.includes(status)) throw new InvalidInputError('status is not of type PayoutRequestState');
  });
  return parsedStatus;
}

export function parseGetPayoutRequestsFilters(req: RequestWithToken): PayoutRequestFilters {
  return {
    requestedById: QueryFilter.extractUndefinedNumberOrArray(req.query.requestedById),
    approvedById: QueryFilter.extractUndefinedNumberOrArray(req.query.approvedById),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    status: parsePayoutRequestStatuses(req),
  };
}
