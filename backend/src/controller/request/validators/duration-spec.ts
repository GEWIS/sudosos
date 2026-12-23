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
 * This is the module page of the duration-spec.
 *
 * @module internal/spec/duration-spec
 */

import {
  Specification, toFail, toPass, ValidationError,
} from '../../../helpers/specification-validation';
import Duration from './duration';
import { INVALID_DATE, INVALID_DATE_DURATION } from './validation-errors';

/**
 * Tests if the string is a valid date.
 */
export function validDate(d: string) {
  if (Number.isNaN(Date.parse(d))) {
    return toFail(INVALID_DATE());
  }
  return toPass(d);
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-](\d{2}):(\d{2})))?$/;

/**
 * Tests if the input is a strict ISO 8601 date (`YYYY-MM-DD`) or date-time with an
 * explicit offset, and that the calendar date exists.
 * @param d - The string to validate
 */
export function validIsoDate(d: string) {
  if (typeof d !== 'string') return toFail(INVALID_DATE());
  const match = ISO_DATE_PATTERN.exec(d);
  if (!match) return toFail(INVALID_DATE());

  const [, year, month, day, hour, minute, second, , offsetHour, offsetMinute] = match;
  const y = Number(year);
  const m = Number(month);
  const dOfMonth = Number(day);
  if (m < 1 || m > 12) return toFail(INVALID_DATE());

  const isLeapYear = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const daysInMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (dOfMonth < 1 || dOfMonth > daysInMonth[m - 1]) return toFail(INVALID_DATE());

  if (hour !== undefined && (Number(hour) > 23 || Number(minute) > 59)) return toFail(INVALID_DATE());
  if (second !== undefined && Number(second) > 59) return toFail(INVALID_DATE());
  if (offsetHour !== undefined && (Number(offsetHour) > 23 || Number(offsetMinute) > 59)) {
    return toFail(INVALID_DATE());
  }
  if (Number.isNaN(Date.parse(d))) return toFail(INVALID_DATE());
  return toPass(d);
}

/**
 * Tests if the string is valid date or undefined
 */
export function validOrUndefinedDate(d: string) {
  if (d === undefined) return toPass(d);
  return validDate(d);
}

/**
 * Tests if the endDate is after startDate
 * @param d - Request to check
 */
function endAfterStart<T extends Duration>(d: T) {
  if (Date.parse(d.endDate) <= Date.parse(d.startDate)) {
    return toFail(INVALID_DATE_DURATION());
  }
  return toPass(d);
}

function durationSpec<T extends Duration>(): Specification<T, ValidationError> {
  return [
    [[validDate], 'startDate', new ValidationError('startDate:')],
    [[validDate], 'endDate', new ValidationError('endDate:')],
    endAfterStart,
  ];
}

export default durationSpec;
