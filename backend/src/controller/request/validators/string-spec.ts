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
 * @module internal/spec/string-spec
 */

import {
  Specification, toFail, toPass, ValidationError,
} from '../../../helpers/specification-validation';
import {
  MAX_STRING_SIZE, NULL_VALUE, REQUIRED_VALUE, ZERO_LENGTH_STRING,
} from './validation-errors';

export const nonZeroString = (p: string) => {
  if (p === '') {
    return toFail(ZERO_LENGTH_STRING());
  }
  return toPass(p);
};

export const maxLength = (length: number) => (p: string) => {
  if (p && p.length > length) {
    return toFail(MAX_STRING_SIZE());
  }
  return toPass(p);
};

const notUndefined = (p: string) => {
  if (p === undefined) return toFail(REQUIRED_VALUE());
  return toPass(p);
};

export const notNull = (p: string) => {
  if (p === null) return toFail(NULL_VALUE());
  return toPass(p);
};

export const notBlank = (p: string) => {
  if (typeof p === 'string' && p.trim() === '') return toFail(ZERO_LENGTH_STRING());
  return toPass(p);
};

/**
 * Specification for a required, non-blank varchar(255) string. Rejects a missing value.
 */
export function requiredNonEmptyColumnSpec(): Specification<string, ValidationError> {
  return [notUndefined, notNull, notBlank, maxLength(255)] as Specification<string, ValidationError>;
}

/**
 * Maximum length of a product, container or point of sale name, matching the `length: 64` columns
 * on `ProductRevision.name`, `ContainerRevision.name` and `PointOfSaleRevision.name`.
 */
export const CATALOG_NAME_MAX_LENGTH = 64;

/**
 * Specification for a product, container or point of sale name. The name is checked as it will be
 * stored: controllers trim it before saving, so a whitespace-only name is rejected
 * and surrounding whitespace does not count towards the length limit.
 */
export function catalogNameSpec(): Specification<string, ValidationError> {
  return [
    (p: string) => {
      if (typeof p !== 'string') return toFail(new ValidationError('must be a string.'));
      const name = p.trim();
      if (name === '') return toFail(ZERO_LENGTH_STRING());
      if (name.length > CATALOG_NAME_MAX_LENGTH) return toFail(MAX_STRING_SIZE());
      return toPass(p);
    },
  ] as Specification<string, ValidationError>;
}

function stringSpec(): Specification<string, ValidationError> {
  return [
    nonZeroString,
  ] as Specification<string, ValidationError>;
}

export default stringSpec;
