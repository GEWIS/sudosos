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
 * @module internal/spec/banner-request-spec
 */

import {
  Specification, toFail, toPass, ValidationError,
} from '../../../helpers/specification-validation';
import BannerRequest from '../banner-request';
import stringSpec from './string-spec';
import durationSpec from './duration-spec';

const validDuration = (duration: number) => {
  if (duration <= 0 || !Number.isInteger(duration)) {
    return toFail(new ValidationError('Duration must be a positive integer.'));
  }
  return toPass(duration);
};

const endDateNotInPast = (endDate: string) => {
  if (Date.parse(endDate) <= new Date().getTime()) {
    return toFail(new ValidationError('End date cannot be in the past.'));
  }
  return toPass(endDate);
};

/**
 * Builds a fresh spec on each call, preventing `ValidationError.join()` from mutating shared trace
 * instances across requests.
 */
export default function bannerRequestSpec(): Specification<BannerRequest, ValidationError> {
  return [
    [stringSpec(), 'name', new ValidationError('name:')],
    [[validDuration], 'duration', new ValidationError('duration:')],
    ...durationSpec<BannerRequest>(),
    [[endDateNotInPast], 'endDate', new ValidationError('endDate:')],
  ];
}
