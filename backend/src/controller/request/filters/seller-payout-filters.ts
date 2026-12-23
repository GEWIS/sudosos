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
import { asDate, asNumber, asString } from '../../../helpers/validators';
import { SellerPayoutFilterParameters, SellerPayoutWindow } from '../../../service/seller-payout-service';
import { InvalidInputError } from '../../../errors';

function parseOptionalBoolean(value: unknown, name: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  throw new InvalidInputError(`${name} must be a boolean.`);
}

/**
 * @throws InvalidInputError when a filter is invalid, or `fromDate` is after `tillDate`.
 */
export function parseSellerPayoutFilters(req: RequestWithToken): SellerPayoutFilterParameters {
  const requestedById = asNumber(req.query.requestedById);
  if (requestedById !== undefined && (!Number.isInteger(requestedById) || requestedById <= 0)) {
    throw new InvalidInputError('requestedById must be a positive integer.');
  }
  const fromDate = asDate(req.query.fromDate);
  const tillDate = asDate(req.query.tillDate);
  if (fromDate && tillDate && fromDate > tillDate) {
    throw new InvalidInputError('fromDate must not be after tillDate.');
  }
  return {
    requestedById,
    fromDate,
    tillDate,
    reference: asString(req.query.reference),
    reversed: parseOptionalBoolean(req.query.reversed, 'reversed'),
  };
}

/**
 * @throws InvalidInputError when the seller, start date or end date is missing or invalid.
 */
export function parseSellerPayoutWindow(req: RequestWithToken): SellerPayoutWindow {
  const requestedById = asNumber(req.query.requestedById);
  const startDate = asDate(req.query.startDate);
  const endDate = asDate(req.query.endDate);
  if (!Number.isInteger(requestedById) || requestedById <= 0) {
    throw new InvalidInputError('requestedById must be a positive integer.');
  }
  if (!startDate) throw new InvalidInputError('startDate is required.');
  if (!endDate) throw new InvalidInputError('endDate is required.');
  return { requestedById, startDate, endDate };
}
