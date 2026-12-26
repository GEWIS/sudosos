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
 * @module GEWIS
 */

import {
  createRemoteJWKSet, customFetch, errors, jwtVerify,
  type FetchImplementation, type JWTVerifyGetKey,
} from 'jose';
import { ConfigurationError, ExternalServiceError } from '../errors';
import GewiswebToken from './gewisweb-token';

/** The `iss` claim of every token GEWIS Web issues. */
const ISSUER = 'https://gewis.nl/';

/** GEWIS Web also publishes RSA keys for other applications. Never extend this list from the token itself. */
const ALGORITHMS = ['EdDSA', 'ES512'] as const;

/** GEWIS Web issues tokens that are valid for five minutes. */
const MAX_TOKEN_AGE_SECONDS = 5 * 60;

/** How far the clock of GEWIS Web may differ from ours. */
const CLOCK_TOLERANCE_SECONDS = 30;

const FETCH_TIMEOUT_MS = 5 * 1000;

const KEYS_MAX_AGE_MS = 10 * 60 * 1000;

/** The minimum time between fetching the keys and fetching them again for an unknown `kid`. */
const UNKNOWN_KID_COOLDOWN_MS = 30 * 1000;

/** The minimum time between a failed fetch and the next one. */
const FAILED_FETCH_COOLDOWN_MS = 5 * 1000;

export interface GewiswebTokenVerifierOptions {
  /** Where GEWIS Web publishes its public keys. */
  jwksUrl: string;
  /** The `aud` claim that marks a token as meant for SudoSOS. Without it, every token is refused. */
  audience: string | undefined;
}

/**
 * Verifies the login tokens of GEWIS Web with the public keys it publishes.
 * Keep one instance for the lifetime of the application, because the instance holds the key cache.
 */
export default class GewiswebTokenVerifier {
  private readonly audience: string | undefined;

  private readonly keySet: JWTVerifyGetKey;

  /** No keys are fetched before this moment, in milliseconds since the epoch. */
  private nextFetchAt = 0;

  public constructor(options: GewiswebTokenVerifierOptions) {
    this.audience = options.audience;
    this.keySet = createRemoteJWKSet(new URL(options.jwksUrl), {
      timeoutDuration: FETCH_TIMEOUT_MS,
      cacheMaxAge: KEYS_MAX_AGE_MS,
      cooldownDuration: UNKNOWN_KID_COOLDOWN_MS,
      [customFetch]: this.fetchKeys,
    });
  }

  /**
   * Verifies the signature and the claims of a token. The caller still has to compare the `nonce` claim with the
   * nonce of the login attempt.
   *
   * @throws ExternalServiceError if the keys of GEWIS Web cannot be loaded.
   * @throws ConfigurationError if no audience is configured.
   * @throws JOSEError if the token is invalid.
   */
  public async verify(token: string): Promise<GewiswebToken> {
    // GEWIS Web signs the tokens of all its applications with the same keys. Without this check, another
    // application could sign in to SudoSOS with a token that a member gave to that application.
    if (this.audience === undefined) {
      throw new ConfigurationError('GEWISWEB_AUDIENCE is not set.');
    }

    const { payload } = await jwtVerify<GewiswebToken>(token, this.getKey, {
      algorithms: [...ALGORITHMS],
      issuer: ISSUER,
      audience: this.audience,
      // Setting a maximum age also makes `iat` required and refuses one in the future.
      maxTokenAge: MAX_TOKEN_AGE_SECONDS,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      requiredClaims: ['exp', 'nonce', 'sub'],
    });
    return payload;
  }

  private readonly getKey: JWTVerifyGetKey = async (header, token) => {
    try {
      return await this.keySet(header, token);
    } catch (error) {
      // The keys are fine, but the token names none of them.
      if (error instanceof errors.JWKSNoMatchingKey || error instanceof errors.JWKSMultipleMatchingKeys) throw error;

      if (Date.now() >= this.nextFetchAt) this.nextFetchAt = Date.now() + FAILED_FETCH_COOLDOWN_MS;
      throw new ExternalServiceError('Could not load the public keys of GEWIS Web.', { cause: error });
    }
  };

  // The cooldown of `jose` only starts after a successful fetch, so an outage needs its own.
  private readonly fetchKeys: FetchImplementation = async (url, options) => {
    if (Date.now() < this.nextFetchAt) throw new ExternalServiceError('The previous fetch failed moments ago.');
    return fetch(url, options);
  };
}
