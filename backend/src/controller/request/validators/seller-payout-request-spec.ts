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
 * @module internal/spec/seller-payout-request-spec
 */

import { CreateSellerPayoutRequest, UpdateSellerPayoutRequest } from '../seller-payout-request';
import {
  Specification, toFail, toPass, ValidationError,
} from '../../../helpers/specification-validation';
import { MAX_STRING_SIZE, ZERO_LENGTH_STRING } from './validation-errors';
import { notNull } from './string-spec';

/** `Seller payout: <reference>` has to fit in the varchar(255) description of the transfer. */
const REFERENCE_MAX_LENGTH = 240;

/** Checks the reference as it will be stored, which is trimmed. */
const validReference = (p: string | undefined) => {
  if (p === undefined) return toPass(p);
  const reference = p.trim();
  if (reference === '') return toFail(ZERO_LENGTH_STRING());
  if (reference.length > REFERENCE_MAX_LENGTH) return toFail(MAX_STRING_SIZE());
  return toPass(p);
};

/**
 * Specification for a create or update request of a seller payout. The controller checks the
 * dates and the service the seller, because those answer with their own error codes. The
 * request model already requires a reference when a payout is created.
 */
export function sellerPayoutRequestSpec<T extends CreateSellerPayoutRequest | UpdateSellerPayoutRequest>():
Specification<T, ValidationError> {
  return [
    [[notNull, validReference], 'reference', new ValidationError('reference:')],
  ] as Specification<T, ValidationError>;
}
