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
 * @module internal/server-settings
 */

/**
 * The product categories every point of sale opens on. A point of sale opens on all products when
 * the category is null or when it sells nothing in that category.
 * @typedef {object} OpeningCategoriesResponse
 * @property {integer} beforeAlcoholTimeId.required - ID of the category to open on before alcohol time - json:{"nullable":true}
 * @property {integer} fromAlcoholTimeId.required - ID of the category to open on from alcohol time - json:{"nullable":true}
 */
export interface OpeningCategoriesResponse {
  beforeAlcoholTimeId: number | null;
  fromAlcoholTimeId: number | null;
}
