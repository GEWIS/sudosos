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
 * @module internal/spec/service-message-request-spec
 */

import {
  isFail, Specification, toFail, toPass, ValidationError,
} from '../../../helpers/specification-validation';
import ServiceMessageRequest from '../service-message-request';
import { validIsoDate } from './duration-spec';

const TITLE_MAX_LENGTH = 120;
const TEXT_MAX_LENGTH = 2000;

function requiredTrimmedText(field: string, maxLength: number) {
  return (value: string) => {
    if (typeof value !== 'string') {
      return toFail(new ValidationError(`${field} must be a non-empty string.`));
    }
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > maxLength) {
      return toFail(new ValidationError(
        `${field} must be a non-empty string of at most ${maxLength} characters.`,
      ));
    }
    return toPass(value);
  };
}

function optionalTrimmedText(field: string, maxLength: number) {
  return (value: string | null | undefined) => {
    if (value === undefined || value === null) return toPass(value);
    if (typeof value !== 'string') {
      return toFail(new ValidationError(`${field} must be a string of at most ${maxLength} characters.`));
    }
    if (value.trim().length > maxLength) {
      return toFail(new ValidationError(`${field} must be at most ${maxLength} characters.`));
    }
    return toPass(value);
  };
}

function futureIsoDate(value: string) {
  if (typeof value !== 'string') {
    return toFail(new ValidationError('must be a valid ISO 8601 date.'));
  }
  const trimmed = value.trim();
  const isoCheck = validIsoDate(trimmed);
  if (isFail(isoCheck)) return isoCheck;
  if (Date.parse(trimmed) <= Date.now()) {
    return toFail(new ValidationError('must be a date strictly in the future.'));
  }
  return toPass(value);
}

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null
    || (typeof value === 'string' && value.trim() === '');
}

function validTimeframe(req: ServiceMessageRequest) {
  const startAbsent = isAbsent(req.timeframeStart);
  const endAbsent = isAbsent(req.timeframeEnd);
  if (startAbsent !== endAbsent) {
    return toFail(new ValidationError(
      'timeframeStart and timeframeEnd must both be provided or both be omitted.',
    ));
  }
  if (startAbsent) return toPass(req);

  if (typeof req.timeframeStart !== 'string') {
    return toFail(new ValidationError('timeframeStart must be a valid ISO 8601 date.'));
  }
  const startTrimmed = req.timeframeStart.trim();
  const startCheck = validIsoDate(startTrimmed);
  if (isFail(startCheck)) {
    return toFail(new ValidationError(`timeframeStart: ${startCheck.fail.value}`));
  }

  if (typeof req.timeframeEnd !== 'string') {
    return toFail(new ValidationError('timeframeEnd must be a valid ISO 8601 date.'));
  }
  const endTrimmed = req.timeframeEnd.trim();
  const endCheck = validIsoDate(endTrimmed);
  if (isFail(endCheck)) {
    return toFail(new ValidationError(`timeframeEnd: ${endCheck.fail.value}`));
  }

  if (Date.parse(endTrimmed) <= Date.parse(startTrimmed)) {
    return toFail(new ValidationError('timeframeEnd must be after timeframeStart.'));
  }
  return toPass(req);
}

/**
 * Builds a fresh specification per request so `ValidationError.join()` does not mutate shared state.
 */
export default function serviceMessageRequestSpec(): Specification<ServiceMessageRequest, ValidationError> {
  return [
    [[requiredTrimmedText('titleEn', TITLE_MAX_LENGTH)], 'titleEn', new ValidationError('titleEn:')],
    [[requiredTrimmedText('textEn', TEXT_MAX_LENGTH)], 'textEn', new ValidationError('textEn:')],
    [[optionalTrimmedText('titleNl', TITLE_MAX_LENGTH)], 'titleNl', new ValidationError('titleNl:')],
    [[optionalTrimmedText('textNl', TEXT_MAX_LENGTH)], 'textNl', new ValidationError('textNl:')],
    [[futureIsoDate], 'showUntil', new ValidationError('showUntil:')],
    validTimeframe,
  ];
}
