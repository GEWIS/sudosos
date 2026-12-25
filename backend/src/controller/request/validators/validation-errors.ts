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
 * @module internal/spec/validation-errors
 */

import { ValidationError } from '../../../helpers/specification-validation';
import { THEME_KEY_MAX_LENGTH } from '../../../entity/organ-setting';

export const INVALID_PRODUCT_ID = (id: number) => new ValidationError(`ID (${id}) is not a valid product id.`);

export const INVALID_PRODUCT_PRICE = () => new ValidationError('Price must be non-negative');

export const INVALID_CONTAINER_ID = (id: number | null) => new ValidationError(`ID (${id}) is not a valid container id.`);

export const CONTAINER_NOT_PUBLIC = (id: number) => new ValidationError(`Container (${id}) is not public and not owned by the owner of the point of sale.`);

export const INVALID_THEME_KEY = () => new ValidationError(`must be a lowercase slug of at most ${THEME_KEY_MAX_LENGTH} characters, like grolsch-green.`);

export const CONTAINER_VALIDATION_FAIL = () => new ValidationError('Container validation failed:');

export const PRODUCT_VALIDATION_FAIL = () => new ValidationError('Product validation failed:');

export const INVALID_DATE = () => new ValidationError('is not a valid Date.');

export const INVALID_DATE_DURATION = () => new ValidationError('End Date must be after the Start Date.');

export const INVALID_USER_ID = () => new ValidationError('must exist.');

export const UNKNOWN_USER_ID = (id: number) => new ValidationError(`User with ID ${id} does not exist.`);

export const INVALID_ORGAN_ID = () => new ValidationError('Owner must be of type ORGAN.');

export const ZERO_LENGTH_STRING = () => new ValidationError('must be a non-zero length string.');

export const MAX_STRING_SIZE = () => new ValidationError('is too long.');

export const NULL_VALUE = () => new ValidationError('must not be null.');

export const INVALID_IBAN = () => new ValidationError('must be a valid IBAN.');

export const INVALID_USER_TYPE = () => new ValidationError('type is not a valid UserType.');

export const INVALID_TRANSACTION_OWNER = () => new ValidationError('Not all transactions have the correct owner.');

export const INVALID_TRANSACTION_IDS = () => new ValidationError('Not all transaction IDs are valid.');

export const NO_TRANSACTION_IDS = () => new ValidationError('No transaction IDs provided.');

export const INVALID_INVOICE_AMOUNT = () => new ValidationError('The amount must equal the sum of the selected transactions.');

export const INVALID_INVOICE_USER_TYPE = () => new ValidationError('User type cannot be invoiced.');

export const TRANSACTION_PAID_BY_TERMINAL = (ids: number[]) => new ValidationError(`Transactions ${ids.join(', ')} were paid by card terminal.`);

export const REQUIRED_VALUE = () => new ValidationError('is required.');

export const INVOICE_IS_DELETED = () => new ValidationError('Invoice is deleted.');

export const INVOICE_IS_PAID = () => new ValidationError('Invoice is paid.');

export const INVOICE_RECIPIENT_DELETED = () => new ValidationError('Invoice recipient is deleted.');

export const INVALID_INVOICE_STATE_TRANSITION = () => new ValidationError('Invoice state can only move forward.');

export const SAME_INVOICE_STATE = () => new ValidationError('Update state is same as current state.');

export const SUBTRANSACTION_ALREADY_INVOICED = (ids: number[]) => new ValidationError(`SubTransactions ${ids}: have already been invoiced.`);

export const INVALID_PIN = () => new ValidationError('PIN is not 4 numbers');

export const WEAK_PASSWORD = () => new ValidationError('Password not strong enough.');

export const EMPTY_ARRAY = () => new ValidationError('is empty.');

export const INVALID_ROLE_ID = (id: number) => new ValidationError(`Role with ID ${id} does not exist.`);

export const INVALID_CUSTOM_ROLE_ID = (id: number) => new ValidationError(`Role with ID ${id} is a system default role.`);

export const INVALID_IMAGE_FILE = (message: string) => new ValidationError(`Image file is not valid: ${message}`);
