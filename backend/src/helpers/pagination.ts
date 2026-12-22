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
 * This is the module page of the pagination.
 *
 * @module helpers
 */

import { Request } from 'express';
import { z } from 'zod';
import Config from '../config';
import { InvalidInputError } from '../errors';

export const PAGINATION_DEFAULT = 25;
export const PAGINATION_MAX = 500;

export const defaultPagination = () => (
  Config.get().pagination.defaultTake || PAGINATION_DEFAULT);
export const maxPagination = () => (
  Config.get().pagination.maxTake || PAGINATION_MAX);

export interface PaginationParameters {
  take?: number;
  skip?: number;
}

export const PaginationResult = z.object({
  take: z.int().meta({ description: 'Number of records queried' }),
  skip: z.int().meta({ description: 'Number of skipped records' }),
  count: z.int().meta({ description: 'Total number of resulting records' }),
}).meta({ id: 'PaginationResult' });
export type PaginationResult = z.infer<typeof PaginationResult>;

/**
 * Check whether the possible take and skip query parameters are valid
 * @param req
 */
export function validateRequestPagination(req: Request): boolean {
  const urlParams = req.query || {};

  if (urlParams.take) {
    const t = parseInt(urlParams.take as string, 10);
    if (Number.isNaN(t) || t.toString().length !== urlParams.take.length
      || t < 0 || !Number.isInteger(t)) return false;
  }
  if (urlParams.skip) {
    const s = parseInt(urlParams.skip as string, 10);
    if (Number.isNaN(s) || s.toString().length !== urlParams.skip.length
      || s < 0 || !Number.isInteger(s)) return false;
  }

  return true;
}

/**
 * Extract possible pagination parameters from the request and put them in the take and skip
 * variables. If one of them (or all of them) is not defined, default values are set.
 *
 * @param req
 * @throws {InvalidInputError} pagination query parameters are not positive integers or undefined
 */
export function parseRequestPagination(req: Request): { take: number, skip: number } {
  if (!validateRequestPagination(req)) throw new InvalidInputError('Invalid pagination parameters');

  const maxTake = maxPagination();

  // Set the default take and skip to the values set in the environment variables.
  // If these are not set, choose 25 and 0 respectively
  let [take, skip] = [
    defaultPagination(),
    0,
  ];

  const urlParams = req.query || {};

  // Parse and validate the take URL parameter
  if (urlParams.take != null && typeof urlParams.take !== 'object') {
    const parsedTake = parseInt(urlParams.take, 10);
    if (!Number.isNaN(parsedTake) && parsedTake >= 0) take = Math.min(parsedTake, maxTake);
  }

  // Parse and validate the skip URL parameter
  if (urlParams.skip != null && typeof urlParams.skip !== 'object') {
    const parsedSkip = parseInt(urlParams.skip, 10);
    if (!Number.isNaN(parsedSkip) && parsedSkip >= 0) skip = parsedSkip;
  }

  return { take, skip };
}

/**
 * Build a paginated response from a [records, count] tuple.
 * Use this in controllers to wrap service results into the standard paginated response format.
 *
 * @param records - The records to include in the response
 * @param count - The total number of matching records (before pagination)
 * @param pagination - The pagination parameters used for the query
 */
export function toResponse<R>(
  records: R[], count: number, pagination: PaginationParameters,
): { _pagination: PaginationResult; records: R[] } {
  return {
    _pagination: { take: pagination.take, skip: pagination.skip, count },
    records,
  };
}

/**
 * Build a paginated response that also carries the cursor of the next page.
 *
 * @param records - The records to include in the response
 * @param count - The total number of matching records (before pagination)
 * @param pagination - The pagination parameters used for the query
 * @param nextCursor - The cursor to fetch the next page with, or null on the last page
 */
export function toCursorResponse<R>(
  records: R[], count: number, pagination: PaginationParameters, nextCursor: string | null,
): { _pagination: PaginationResult & { nextCursor: string | null }; records: R[] } {
  const response = toResponse(records, count, pagination);
  return { _pagination: { ...response._pagination, nextCursor }, records };
}
