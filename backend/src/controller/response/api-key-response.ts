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

import BaseResponse from './base-response';
import type { BaseUserResponse } from './user-response';

/**
 * @typedef {object} BaseApiKeyResponse
 * @property {integer} id.required - The id of the key
 * @property {string} name.required - The name of the key
 */
export interface BaseApiKeyResponse {
  id: number;
  name: string;
}

/**
 * @typedef {object} ApiKeyScopeResponse
 * @property {string} entity.required - The resource the scope is about
 * @property {string} action.required - What the key may do with the resource
 * @property {Array<string>} attributes.required - The fields the scope covers. `*` covers all of them
 */
export interface ApiKeyScopeResponse {
  entity: string;
  action: string;
  attributes: string[];
}

/**
 * @typedef {object} ApiKeyScopeOptionResponse
 * @property {string} entity.required - The resource the scope is about
 * @property {string} action.required - What a key may do with the resource
 * @property {Array<string>} attributes.required - The fields the scope always covers. Send all of them
 * @property {Array<string>} optionalAttributes.required - The fields that can be added to the scope
 */
export interface ApiKeyScopeOptionResponse {
  entity: string;
  action: string;
  attributes: string[];
  optionalAttributes: string[];
}

/**
 * @typedef {allOf|BaseResponse} ApiKeyResponse
 * @property {string} name.required - The name of the key
 * @property {string} prefix.required - The first characters of the secret
 * @property {BaseUserResponse} createdBy.required - Who created the key
 * @property {string} expiresOn.required - The last day the key works (`YYYY-MM-DD`, Dutch time). Null when it never expires - json:{"nullable":true}
 * @property {boolean} expired.required - Whether the key stopped working because it expired
 * @property {string} lastUsedAt.required - When the current secret was last used, accurate to a minute. Null when it was never used - json:{"nullable":true}
 * @property {integer} revision.required - Send this along when changing or rolling the key
 * @property {Array<ApiKeyScopeResponse>} scopes.required - What the key may do
 */
export interface ApiKeyResponse extends BaseResponse {
  name: string;
  prefix: string;
  createdBy: BaseUserResponse;
  expiresOn: string | null;
  expired: boolean;
  lastUsedAt: string | null;
  revision: number;
  scopes: ApiKeyScopeResponse[];
}

/**
 * @typedef {allOf|ApiKeyResponse} ApiKeyWithSecretResponse
 * @property {string} secret.required - The full key. This is the only time it is shown
 */
export interface ApiKeyWithSecretResponse extends ApiKeyResponse {
  secret: string;
}
