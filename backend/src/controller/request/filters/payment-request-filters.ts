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
import { asNumber } from '../../../helpers/validators';
import { InvalidInputError } from '../../../errors';
import { PaymentRequestStatus } from '../../../entity/payment-request/payment-request-status';
import { PaymentRequestFilterParameters } from '../../../service/payment-request-service';

/**
 * Parses list-PaymentRequests query parameters into
 * {@link stripe/payment-request-service!PaymentRequestFilterParameters | PaymentRequestFilterParameters}.
 * Throws {@link internal/errors!InvalidInputError | InvalidInputError} for a non-numeric id,
 * unknown status or invalid date so the controller can return 400.
 */
export function parseGetPaymentRequestsFilters(
  req: RequestWithToken,
  options: { ignoreForId?: boolean } = {},
): PaymentRequestFilterParameters {
  const q = req.query || {};
  const filters: PaymentRequestFilterParameters = {};
  if (!options.ignoreForId && typeof q.forId === 'string') {
    try {
      filters.forId = asNumber(q.forId);
    } catch {
      throw new InvalidInputError('Invalid forId');
    }
  }
  if (typeof q.createdById === 'string') {
    try {
      filters.createdById = asNumber(q.createdById);
    } catch {
      throw new InvalidInputError('Invalid createdById');
    }
  }
  if (q.status !== undefined) {
    const allowed = Object.values(PaymentRequestStatus) as string[];
    const statuses = Array.isArray(q.status) ? q.status : [q.status];
    for (const status of statuses) {
      if (typeof status !== 'string' || !allowed.includes(status)) {
        throw new InvalidInputError(`Invalid status: ${String(status)}`);
      }
    }
    filters.status = statuses as PaymentRequestStatus[];
  }
  if (typeof q.fromDate === 'string') {
    const d = new Date(q.fromDate);
    if (Number.isNaN(d.getTime())) throw new InvalidInputError('Invalid fromDate');
    filters.fromDate = d;
  }
  if (typeof q.tillDate === 'string') {
    const d = new Date(q.tillDate);
    if (Number.isNaN(d.getTime())) throw new InvalidInputError('Invalid tillDate');
    filters.tillDate = d;
  }
  return filters;
}
