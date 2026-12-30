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
 * Authentication within SudoSOS is based around [JWT tokens](https://jwt.io/). However, there are many ways to retrieve
 * a  JWT token, and the token itself is not stored in SudoSOS. Instead, the token is stored in the user's browser,
 * and is sent with every request to SudoSOS.
 *
 * The received JWT token is then validated by SudoSOS. If the token is valid, the api request is authorized and is processed.
 *
 * To retrieve a JWT token, a user can use one of the following methods:
 * - {@link GewiswebAuthenticationRequest | GEWIS Web Authentication}.
 * - {@link PinAuthenticator | PIN Authentication}.
 * - {@link LDAPAuthenticator | LDAP Authentication}.
 * - {@link NfcAuthenticator | NFC Authentication}.
 * - {@link KeyAuthenticator | API Key Authentication}.
 * - {@link EanAuthenticator | EAN (barcode) authentication}.
 *
 * Most of these methods are a {@link HashBasedAuthenticationMethod | hash-based authentication method}, where a secret is hashed and stored in the database,
 * and later compared against the input of the user.
 *
 * @module authentication
 * @mergeTarget
 */


import User, { TermsOfServiceStatus } from '../entity/user/user';

/**
 * The contents of the JWT used for user authentication.
 */
export default class JsonWebToken {
  public user: User;

  /**
   * The TOS status of the user, computed against the current TOS version
   * at the time the token was signed.
   */
  public acceptedToS?: TermsOfServiceStatus;

  /**
   * The names of the roles that are assigned to the specific user. Permission
   * checks match roles by name. When the token carries {@link roleIds}, the
   * token middleware replaces these with the current names of those roles on
   * every request.
   */
  public roles: string[];

  /**
   * The ids of the roles in {@link roles} when the token was signed. Ids are
   * never reused, so a role that is deleted, or a new role that takes the name
   * of a deleted or renamed one, never grants its permissions to this token.
   * Optional; tokens signed before ids were added lack it. When absent, the
   * stored role names are kept.
   */
  public roleIds?: number[];

  /**
   * Whether this token should still be able to access
   * all endpoints in maintenance mode
   */
  public overrideMaintenance?: boolean;

  public organs?: User[];

  /**
   * The POS identifier. If present, this token is a "lesser" token
   * (restricted access token created via PIN/NFC authentication).
   */
  public posId?: number;

  /**
   * The token version of the point of sale when the token was signed. Present on
   * tokens of a `POINT_OF_SALE` user and on lesser tokens (`posId` set). Missing
   * counts as `0`, so tokens signed before token versions existed keep working
   * until the first unpair.
   */
  public posTokenVersion?: number;

  /**
   * Whether the request was made with an API key. Such a token only exists during the request and is
   * never signed. The type of the user does not tell, because an integration from AD can sign in.
   */
  public apiKey?: boolean;

  /**
   * The JWT issued-at field. Set automatically by signing the token.
   */
  public readonly iat?: number;

  /**
   * The JWT expiry field. Set automatically by signing the token.
   */
  public readonly exp?: number;

  /**
   * The JWT not-before field. Set automatically by signing the token.
   */
  public readonly nbf?: number;
}
