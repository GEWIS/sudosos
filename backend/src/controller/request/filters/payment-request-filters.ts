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

const PAYMENT_REQUEST_STATUSES = new Set<unknown>(Object.values(PaymentRequestStatus));

function parseId(value: string, field: string): number {
  try {
    return asNumber(value);
  } catch {
    throw new InvalidInputError(`Invalid ${field}`);
  }
}

function parseDate(value: string, field: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new InvalidInputError(`Invalid ${field}`);
  return date;
}

function parseStatuses(value: unknown): PaymentRequestStatus[] {
  const statuses: unknown[] = Array.isArray(value) ? value : [value];
  for (const status of statuses) {
    if (!PAYMENT_REQUEST_STATUSES.has(status)) throw new InvalidInputError(`Invalid status: ${String(status)}`);
  }
  return statuses as PaymentRequestStatus[];
}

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
  if (!options.ignoreForId && typeof q.forId === 'string') filters.forId = parseId(q.forId, 'forId');
  if (typeof q.createdById === 'string') filters.createdById = parseId(q.createdById, 'createdById');
  if (q.status !== undefined) filters.status = parseStatuses(q.status);
  if (typeof q.fromDate === 'string') filters.fromDate = parseDate(q.fromDate, 'fromDate');
  if (typeof q.tillDate === 'string') filters.tillDate = parseDate(q.tillDate, 'tillDate');
  return filters;
}
