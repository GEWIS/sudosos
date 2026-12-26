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

import { expect } from 'chai';
import { getLatestStatus } from '../../../src/helpers/latest-status';

interface StatusRow {
  id: number;
  createdAt: Date;
  state: string;
}

function status(id: number, createdAt: Date, state: string): StatusRow {
  return { id, createdAt, state };
}

describe('getLatestStatus', () => {
  it('should return undefined for an empty or missing list', () => {
    expect(getLatestStatus([])).to.be.undefined;
    expect(getLatestStatus(undefined)).to.be.undefined;
  });

  it('should return the newest status regardless of array order', () => {
    const older = status(5, new Date(2026, 0, 1), 'CREATED');
    const newer = status(1, new Date(2026, 0, 2), 'PAID');

    expect(getLatestStatus([older, newer])).to.equal(newer);
    expect(getLatestStatus([newer, older])).to.equal(newer);
  });

  it('should pick the highest id when timestamps tie', () => {
    const createdAt = new Date();
    const lower = status(1, createdAt, 'CREATED');
    const higher = status(2, createdAt, 'DELETED');

    expect(getLatestStatus([lower, higher])).to.equal(higher);
    expect(getLatestStatus([higher, lower])).to.equal(higher);
  });

  it('should not reorder the input array', () => {
    const createdAt = new Date();
    const rows = [
      status(1, createdAt, 'CREATED'),
      status(2, createdAt, 'DELETED'),
    ];

    expect(getLatestStatus(rows)).to.equal(rows[1]);
    expect(rows.map((row) => row.id)).to.deep.equal([1, 2]);
  });
});
