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
 * This is the module page of the permission-vocabulary-response.
 *
 * @module rbac
 */

/**
 * @typedef {object} PermissionVocabularyResponse -
 * A resource and action pair that the server checks permissions for.
 * @property {string} entity.required - The name of the entity the permission is about.
 * @property {string} action.required - The action on the entity.
 * @property {Array<string>} relations.required - Every relation a check can pass for this pair.
 *    Always contains 'all'.
 * @property {Array<string>} attributes.required - The named attributes a check asks for, besides '*'.
 *    Empty when every check asks for all attributes, so only '*' grants access.
 */
export default interface PermissionVocabularyResponse {
  entity: string;
  action: string;
  relations: string[];
  attributes: string[];
}
