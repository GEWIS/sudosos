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
 * This is the module page of the gewisweb-authentication-request.
 *
 * @module authentication
 */

/**
 * @typedef {object} GewiswebAuthenticationRequest
 * @property {string} token.required The gewisweb JWT token.
 * @property {string} nonce.required The nonce passed to GEWIS Web when starting the login. Must equal the token's `nonce` claim; also salts the SudoSOS token.
 */
export default interface GewiswebAuthenticationRequest {
  token: string,
  nonce: string,
}
