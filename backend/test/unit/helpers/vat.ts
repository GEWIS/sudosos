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
import { splitVat } from '../../../src/helpers/vat';

describe('splitVat', () => {
  // Issued documents hold these amounts. If this test fails, fix the formula, not the test.
  it('should keep giving the amounts on issued documents', () => {
    const issued: [inclVat: number, percentage: number, exclVat: number, vat: number][] = [
      [100, 21, 83, 17],
      [150, 21, 124, 26],
      [1000, 21, 826, 174],
      [1, 21, 1, 0],
      [3, 21, 2, 1],
      [75, 9, 69, 6],
      [100, 9, 92, 8],
      [1000, 9, 917, 83],
      [150, 0, 150, 0],
      [0, 21, 0, 0],
    ];

    for (const [inclVat, percentage, exclVat, vat] of issued) {
      expect(splitVat(inclVat, percentage), `${inclVat} at ${percentage}%`).to.deep.equal({ exclVat, vat });
    }
  });
});
