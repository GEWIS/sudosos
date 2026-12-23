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
 * This is the module page of the inactive-administrative-cost-spec.
 *
 * @module internal/spec/inactive-administrative-cost-spec
 */

import {
  CreateInactiveAdministrativeCostReportRequest,
  CreateInactiveAdministrativeCostRequest,
  HandoutInactiveAdministrativeCostsRequest,
  UpdateInactiveAdministrativeCostReportRequest,
} from '../inactive-administrative-cost-request';
import { INVALID_USER_ID } from './validation-errors';
import {
  Specification,
  toFail,
  toPass,
  ValidationError,
} from '../../../helpers/specification-validation';
import UserService from '../../../service/user-service';
import { validIsoDate } from './duration-spec';
import { nonEmptyReference } from './general-validators';

/**
 * Check whether the given forId belongs to a valid user.
 */
async function verifyValidUserId<T extends CreateInactiveAdministrativeCostRequest>(p: T) {
  if (p.forId == null) return toFail(INVALID_USER_ID());

  const user = await new UserService().getSingleUser(p.forId);

  return user != undefined ? toPass(p) : toFail(INVALID_USER_ID());
}

/**
 * Check whether all provided userIds belong to existing users.
 */
async function verifyAllUserIdsExist<T extends HandoutInactiveAdministrativeCostsRequest>(p: T) {
  if (!Array.isArray(p.userIds)) {
    return toFail(new ValidationError('userIds is not an Array.'));
  }

  const users = await new UserService().getExistingUserIds(p.userIds);
  if (users.length !== p.userIds.length) {
    return toFail(new ValidationError('userIds is not a valid array of user IDs'));
  }

  return toPass(p);
}

/**
 * Specification for a CreateInactiveAdministrativeCostRequest.
 * Validates that forId is a valid user.
 */
export function createInactiveAdministrativeCostRequestSpec():
Specification<CreateInactiveAdministrativeCostRequest, ValidationError> {
  return [verifyValidUserId];
}

/**
 * Specification for a HandoutInactiveAdministrativeCostsRequest.
 * Validates that all userIds belong to existing users.
 */
export function handoutInactiveAdministrativeCostsRequestSpec():
Specification<HandoutInactiveAdministrativeCostsRequest, ValidationError> {
  return [verifyAllUserIdsExist];
}

/**
 * Specification for an UpdateInactiveAdministrativeCostReportRequest.
 * Validates that the reference is non-empty.
 */
export function updateInactiveAdministrativeCostReportRequestSpec():
Specification<UpdateInactiveAdministrativeCostReportRequest, ValidationError> {
  return [
    [[nonEmptyReference], 'reference', new ValidationError('reference:')],
  ];
}

/**
 * Specification for a CreateInactiveAdministrativeCostReportRequest.
 * Validates that both dates are ISO 8601 dates and that the reference is non-empty.
 */
export function createInactiveAdministrativeCostReportRequestSpec():
Specification<CreateInactiveAdministrativeCostReportRequest, ValidationError> {
  return [
    [[validIsoDate], 'fromDate', new ValidationError('fromDate:')],
    [[validIsoDate], 'toDate', new ValidationError('toDate:')],
    [[nonEmptyReference], 'reference', new ValidationError('reference:')],
  ];
}
