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
import { asBoolean, asDate, asNumber, asString, asUserType } from '../../../helpers/validators';
import { InvalidInputError } from '../../../errors';
import { UserType } from '../../../entity/user/user';
import {
  FINANCIAL_MUTATION_KINDS,
  FinancialMutationKind,
  FinancialMutationsFilterParams,
  UserFilterParameters,
} from '../../../service/user-service';
import { UserSearchParameters } from '../../../service/user-search-service';
import { PaginationParameters, parseRequestPagination } from '../../../helpers/pagination';

/**
 * Extracts the user filters from the request. A given `type` takes precedence over the `type`
 * query parameter.
 */
export function parseGetUsersFilters(req: RequestWithToken, type?: UserType): UserFilterParameters {
  let assignedRoleIds: number[];
  if (req.query.assignedRoleIds && Array.isArray(req.query.assignedRoleIds)) {
    assignedRoleIds = req.query.assignedRoleIds.map((r) => Number(r));
  } else if (req.query.assignedRoleIds) {
    assignedRoleIds = [Number(req.query.assignedRoleIds)];
  }

  return {
    search: req.query.search as string,
    active: req.query.active !== undefined && req.query.active !== '' ? asBoolean(req.query.active) : undefined,
    ofAge: req.query.ofAge !== undefined && req.query.ofAge !== '' ? asBoolean(req.query.ofAge) : undefined,
    id: asNumber(req.query.id),
    assignedRoleIds,
    organId: asNumber(req.query.organ),
    deleted: req.query.deleted !== undefined && req.query.deleted !== '' ? asBoolean(req.query.deleted) : false,
    type: type ?? asUserType(req.query.type),
  };
}

const USER_SEARCH_MAX_LENGTH = 100;
const USER_SEARCH_MAX_TAKE = 100;

/**
 * Extracts what to search for in the user search.
 * @throws InvalidInputError when a parameter is invalid, or when neither a search text nor a point
 * of sale is given.
 */
export function parseUserSearchFilters(req: RequestWithToken): UserSearchParameters {
  const search = asString(req.query.search)?.trim();
  if (search?.length > USER_SEARCH_MAX_LENGTH) {
    throw new InvalidInputError(`The search cannot be longer than ${USER_SEARCH_MAX_LENGTH} characters.`);
  }

  const pointOfSaleId = asNumber(req.query.pointOfSaleId);
  if (pointOfSaleId !== undefined && (!Number.isSafeInteger(pointOfSaleId) || pointOfSaleId < 1)) {
    throw new InvalidInputError('The pointOfSaleId is not a valid ID.');
  }
  if (!search && pointOfSaleId === undefined) {
    throw new InvalidInputError('Give a search text, a pointOfSaleId, or both.');
  }
  return { search, pointOfSaleId };
}

/** Extracts the page of the user search, which has a lower maximum than other lists. */
export function parseUserSearchPagination(req: RequestWithToken): PaginationParameters {
  const { take, skip } = parseRequestPagination(req);
  return { take: Math.min(take, USER_SEARCH_MAX_TAKE), skip };
}

function asFinancialMutationKinds(input: unknown): FinancialMutationKind[] | undefined {
  if (input === undefined) return undefined;
  const values = Array.isArray(input) ? input : [input];
  const invalid = values.filter((v) => !FINANCIAL_MUTATION_KINDS.includes(v as FinancialMutationKind));
  if (invalid.length > 0) {
    throw new InvalidInputError(`Invalid kind '${invalid.join(', ')}'. Must be one of: ${FINANCIAL_MUTATION_KINDS.join(', ')}`);
  }
  return Array.from(new Set(values as FinancialMutationKind[]));
}

export function parseGetFinancialMutationsFilters(req: RequestWithToken): FinancialMutationsFilterParams {
  return {
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    kind: asFinancialMutationKinds(req.query.kind),
  };
}
