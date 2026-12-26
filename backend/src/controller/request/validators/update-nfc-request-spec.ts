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
 * @module internal/spec/update-nfc-request-spec
 */

import { Specification, ValidationError } from '../../../helpers/specification-validation';
import UpdateNfcRequest from '../update-nfc-request';
import { nonZeroString } from './string-spec';

/**
 * We make it a function since we use a SubSpecification
 *    Otherwise it reuses the validationerror internal in memory.
 */
export function updateNfcRequestSpecFactory(): Specification<UpdateNfcRequest, ValidationError> {
  return [
    [[nonZeroString], 'nfcCode', new ValidationError('')],
  ];
}
