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
 * This is the module page of the payout-request-request-spec.
 *
 * @module internal/spec/payout-request-request-spec
 */

import validator from 'validator';
import PayoutRequestRequest from '../payout-request-request';
import {
  Specification, toFail, toPass, ValidationError,
} from '../../../helpers/specification-validation';
import { requiredNonEmptyColumnSpec } from './string-spec';
import { INVALID_IBAN } from './validation-errors';

/**
 * Checks the country's IBAN format and the check digits, so a typo is rejected.
 * Spaces, hyphens and lower case are allowed.
 */
const validIban = (p: string) => {
  if (!validator.isIBAN(p)) return toFail(INVALID_IBAN());
  return toPass(p);
};

/**
 * Specification for a PayoutRequestRequest.
 * Registered with the async validator middleware; checks the bank details against their
 * non-empty varchar(255) columns and the account number as an IBAN. The controller checks
 * the amount and the service the requester, because those answer with their own error codes.
 */
export function payoutRequestRequestSpec(): Specification<PayoutRequestRequest, ValidationError> {
  return [
    [[...requiredNonEmptyColumnSpec(), validIban], 'bankAccountNumber', new ValidationError('bankAccountNumber:')],
    [requiredNonEmptyColumnSpec(), 'bankAccountName', new ValidationError('bankAccountName:')],
  ];
}
