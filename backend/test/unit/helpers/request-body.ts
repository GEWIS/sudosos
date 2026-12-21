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

import { Request } from 'express';
import { expect } from 'chai';
import { getRequestBody } from '../../../src/helpers/request-body';

describe('getRequestBody', (): void => {
  const withBody = (body: unknown) => ({ body } as Request);

  it('should return the body when it is a plain object', () => {
    const body = { forId: 1 };
    expect(getRequestBody<{ forId: number }>(withBody(body))).to.equal(body);
  });

  it('should return an empty object for a missing body', () => {
    expect(getRequestBody(withBody(undefined))).to.deep.equal({});
  });

  it('should return an empty object for a null body', () => {
    expect(getRequestBody(withBody(null))).to.deep.equal({});
  });

  it('should return an empty object for an array body', () => {
    expect(getRequestBody(withBody([{ forId: 1 }]))).to.deep.equal({});
  });

  it('should return an empty object for a primitive body', () => {
    expect(getRequestBody(withBody('forId'))).to.deep.equal({});
  });
});
