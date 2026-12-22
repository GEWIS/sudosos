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
 * This is the module page of the debtor-request-spec.
 *
 * @module internal/spec/debtor-request-spec
 */

import {
  Specification,
  toFail,
  toPass,
  ValidationError,
} from '../../../helpers/specification-validation';
import {
  CreateFineReportRequest,
  HandoutFinesRequest,
  NotifyDebtRequest,
} from '../debtor-request';
import { usersMustExist } from './general-validators';
import { validDate, validIsoDate } from './duration-spec';

/**
 * Specification for a HandoutFinesRequest (used by both POST /fines/handouts and POST /fines/notify).
 * Validates that all userIds belong to existing users and that referenceDate is a valid date string.
 */
export function handoutFinesRequestSpec(): Specification<HandoutFinesRequest, ValidationError> {
  return [
    [[usersMustExist], 'userIds', new ValidationError('userIds:')],
    [[validDate], 'referenceDate', new ValidationError('referenceDate:')],
  ];
}

/**
 * Specification for a NotifyDebtRequest (used by POST /fines/notify/debt).
 * Validates that all userIds belong to existing users.
 */
export function notifyDebtRequestSpec(): Specification<NotifyDebtRequest, ValidationError> {
  return [
    [[usersMustExist], 'userIds', new ValidationError('userIds:')],
  ];
}

/**
 * Validates that the reference is a non-empty string after trimming and fits in varchar(255).
 */
function nonEmptyReference(p: string) {
  if (typeof p !== 'string' || p.trim() === '') {
    return toFail(new ValidationError('reference must not be empty.'));
  }
  if (p.trim().length > 255) {
    return toFail(new ValidationError('reference must be at most 255 characters.'));
  }
  return toPass(p);
}

/**
 * Specification for a CreateFineReportRequest.
 * Validates that both dates are valid date strings and that the reference is non-empty.
 */
export function createFineReportRequestSpec(): Specification<CreateFineReportRequest, ValidationError> {
  return [
    [[validIsoDate], 'fromDate', new ValidationError('fromDate:')],
    [[validIsoDate], 'toDate', new ValidationError('toDate:')],
    [[nonEmptyReference], 'reference', new ValidationError('reference:')],
  ];
}
