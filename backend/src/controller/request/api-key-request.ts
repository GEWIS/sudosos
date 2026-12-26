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
 * @module api-keys
 */

import { ApiKeyScope } from '../../rbac/api-key-scopes';

/**
 * @typedef {object} ApiKeyScopeRequest
 * @property {string} entity.required - The resource the scope is about
 * @property {string} action.required - What the key may do with the resource
 * @property {Array<string>} attributes.required - The fields the scope covers, as listed by `GET /api-keys/scopes`
 */

/**
 * @typedef {object} CreateApiKeyRequest
 * @property {string} name.required - The unique name of the key, at most 64 characters
 * @property {string} expiresOn - The last day the key works (`YYYY-MM-DD`, Dutch time). Null or left out for a key that never expires - json:{"nullable":true}
 * @property {Array<ApiKeyScopeRequest>} scopes.required - What the key may do, at least one scope
 */
export interface CreateApiKeyRequest {
  name: string;
  expiresOn?: string | null;
  scopes: ApiKeyScope[];
}

/**
 * @typedef {object} UpdateApiKeyRequest
 * @property {integer} revision.required - The revision of the key that the change is based on
 * @property {string} name - The unique name of the key, at most 64 characters
 * @property {string} expiresOn - The last day the key works (`YYYY-MM-DD`, Dutch time). Null for a key that never expires - json:{"nullable":true}
 * @property {Array<ApiKeyScopeRequest>} scopes - What the key may do. Replaces all its scopes
 */
export interface UpdateApiKeyRequest {
  revision: number;
  name?: string;
  expiresOn?: string | null;
  scopes?: ApiKeyScope[];
}

/**
 * @typedef {object} RollApiKeyRequest
 * @property {integer} revision.required - The revision of the key that is rolled
 * @property {string} expiresOn - The last day the new secret works (`YYYY-MM-DD`, Dutch time). Null for a key that never expires. Left out, the key keeps its expiry date, which an expired key cannot - json:{"nullable":true}
 */
export interface RollApiKeyRequest {
  revision: number;
  expiresOn?: string | null;
}
