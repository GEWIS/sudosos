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

import http from 'http';
import type { AddressInfo } from 'net';
import {
  exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK, type JWTPayload,
} from 'jose';
import { loopbackHost } from './network-helpers';

export const GEWISWEB_TEST_AUDIENCE = 'sudosos-test-audience';

type Algorithm = 'EdDSA' | 'ES512' | 'RS512';

export interface GewiswebTestKey {
  alg: Algorithm;
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JWK;
}

export async function generateGewiswebKey(alg: Algorithm, kid: string): Promise<GewiswebTestKey> {
  const { publicKey, privateKey } = await generateKeyPair(alg);
  return { alg, kid, privateKey, publicJwk: { ...await exportJWK(publicKey), alg, kid, use: 'sig' } };
}

/**
 * Signs a token like GEWIS Web does.
 * @param claims - Merged over the claims of a valid token. A claim that is `undefined` is left out.
 */
export function signGewiswebToken(key: GewiswebTestKey, claims: JWTPayload = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: 'https://gewis.nl/',
    aud: GEWISWEB_TEST_AUDIENCE,
    iat: now,
    exp: now + 300,
    nonce: 'HelloWorld',
    sub: '11',
    ...claims,
  }).setProtectedHeader({ alg: key.alg, kid: key.kid }).sign(key.privateKey);
}

/** A local stand-in for the server that publishes the public keys of GEWIS Web. */
export class GewiswebKeyServer {
  public keys: GewiswebTestKey[] = [];

  /** Replaces the key set in the response when set. */
  public body: string | undefined;

  public status = 200;

  public requests = 0;

  private readonly server = http.createServer((req, res) => {
    this.requests += 1;
    res.writeHead(this.status, { 'Content-Type': 'application/json' });
    res.end(this.body ?? JSON.stringify({ keys: this.keys.map((key) => key.publicJwk) }));
  });

  public async start(): Promise<void> {
    await new Promise<void>((resolve) => { this.server.listen(0, resolve); });
  }

  public async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => { this.server.close(() => resolve()); });
  }

  public get url(): string {
    const address = this.server.address() as AddressInfo;
    return `http://${loopbackHost(address)}:${address.port}/.well-known/jwks.json`;
  }
}
