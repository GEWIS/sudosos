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
import { SignJWT, UnsecuredJWT } from 'jose';
import sinon from 'sinon';
import GewiswebTokenVerifier from '../../../src/gewis/gewisweb-token-verifier';
import { ConfigurationError, ExternalServiceError } from '../../../src/errors';
import {
  generateGewiswebKey,
  GEWISWEB_TEST_AUDIENCE,
  GewiswebKeyServer,
  GewiswebTestKey,
  signGewiswebToken,
} from '../../helpers/gewisweb-helpers';

describe('GewiswebTokenVerifier', () => {
  let eddsa: GewiswebTestKey;
  let es512: GewiswebTestKey;
  let rs512: GewiswebTestKey;
  let server: GewiswebKeyServer;
  let verifier: GewiswebTokenVerifier;
  let clock: sinon.SinonFakeTimers;

  const now = () => Math.floor(Date.now() / 1000);

  beforeAll(async () => {
    eddsa = await generateGewiswebKey('EdDSA', 'eddsa-1');
    es512 = await generateGewiswebKey('ES512', 'es512-1');
    rs512 = await generateGewiswebKey('RS512', 'rs512-1');
  });

  beforeEach(async () => {
    server = new GewiswebKeyServer();
    server.keys = [eddsa, es512, rs512];
    await server.start();
    verifier = new GewiswebTokenVerifier({ jwksUrl: server.url, audience: GEWISWEB_TEST_AUDIENCE });
    clock = sinon.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
  });

  afterEach(async () => {
    clock.restore();
    await server.stop();
  });

  async function expectInvalid(token: string, code: string, message?: RegExp) {
    const error = await verifier.verify(token).then((): undefined => undefined, (e: Error) => e);
    expect(error).to.be.an('error').that.includes({ code });
    if (message) expect(error.message).to.match(message);
  }

  describe('signature', () => {
    it('should accept EdDSA and ES512 tokens', async () => {
      expect(await verifier.verify(await signGewiswebToken(eddsa))).to.include({ sub: '11', nonce: 'HelloWorld' });
      expect(await verifier.verify(await signGewiswebToken(es512))).to.include({ sub: '11', nonce: 'HelloWorld' });
    });

    it('should refuse an HS512 token without fetching the keys', async () => {
      const token = await new SignJWT({ sub: '11', nonce: 'HelloWorld' })
        .setProtectedHeader({ alg: 'HS512', kid: eddsa.kid })
        .sign(new TextEncoder().encode(JSON.stringify(eddsa.publicJwk).padEnd(64)));

      await expectInvalid(token, 'ERR_JOSE_ALG_NOT_ALLOWED');
      expect(server.requests).to.equal(0);
    });

    it('should refuse an unsigned token', async () => {
      await expectInvalid(new UnsecuredJWT({ sub: '11', nonce: 'HelloWorld' }).encode(), 'ERR_JOSE_ALG_NOT_ALLOWED');
    });

    it('should refuse a published key of another algorithm', async () => {
      await expectInvalid(await signGewiswebToken(rs512), 'ERR_JOSE_ALG_NOT_ALLOWED');
    });

    it('should refuse a token signed by another key with a known kid', async () => {
      const imposter = await generateGewiswebKey('EdDSA', eddsa.kid);
      await expectInvalid(await signGewiswebToken(imposter), 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED');
    });

    it('should refuse something that is not a token', async () => {
      await expectInvalid('not-a-token', 'ERR_JWS_INVALID');
    });
  });

  describe('claims', () => {
    it.each(['iss', 'aud', 'exp', 'iat', 'nonce', 'sub'])('should refuse a token without %s', async (claim) => {
      const token = await signGewiswebToken(eddsa, { [claim]: undefined });
      await expectInvalid(token, 'ERR_JWT_CLAIM_VALIDATION_FAILED', new RegExp(`missing required "${claim}"`));
    });

    it('should refuse another issuer or audience', async () => {
      await expectInvalid(await signGewiswebToken(eddsa, { iss: 'https://example.com/' }), 'ERR_JWT_CLAIM_VALIDATION_FAILED', /"iss"/);
      await expectInvalid(await signGewiswebToken(eddsa, { aud: 'another-app' }), 'ERR_JWT_CLAIM_VALIDATION_FAILED', /"aud"/);
    });

    it('should refuse an expired token', async () => {
      await expectInvalid(await signGewiswebToken(eddsa, { exp: now() - 60 }), 'ERR_JWT_EXPIRED', /"exp"/);
    });

    it('should refuse a token that was issued too long ago', async () => {
      await expectInvalid(await signGewiswebToken(eddsa, { iat: now() - 600 }), 'ERR_JWT_EXPIRED', /"iat"/);
    });

    it('should refuse a token that is not valid yet', async () => {
      await expectInvalid(await signGewiswebToken(eddsa, { nbf: now() + 60 }), 'ERR_JWT_CLAIM_VALIDATION_FAILED', /"nbf"/);
      await expectInvalid(await signGewiswebToken(eddsa, { iat: now() + 60 }), 'ERR_JWT_CLAIM_VALIDATION_FAILED', /"iat"/);
    });

    it('should allow a small clock difference', async () => {
      await verifier.verify(await signGewiswebToken(eddsa, { iat: now() + 10, nbf: now() + 10 }));
      await verifier.verify(await signGewiswebToken(eddsa, { exp: now() - 10 }));
    });

    it('should refuse every token when no audience is configured', async () => {
      const unconfigured = new GewiswebTokenVerifier({ jwksUrl: server.url, audience: undefined });
      await expect(unconfigured.verify(await signGewiswebToken(eddsa))).to.be.rejectedWith(ConfigurationError);
    });
  });

  describe('key cache', () => {
    it('should cache the keys and refresh them after ten minutes', async () => {
      await verifier.verify(await signGewiswebToken(eddsa));
      await verifier.verify(await signGewiswebToken(es512));
      expect(server.requests).to.equal(1);

      clock.tick(10 * 60 * 1000 + 1);
      await verifier.verify(await signGewiswebToken(eddsa));
      expect(server.requests).to.equal(2);
    });

    it('should pick up a rotated key, and refuse the removed one', async () => {
      await verifier.verify(await signGewiswebToken(eddsa));
      const rotated = await generateGewiswebKey('EdDSA', 'eddsa-2');
      server.keys = [rotated];

      clock.tick(31 * 1000);
      await verifier.verify(await signGewiswebToken(rotated));
      expect(server.requests).to.equal(2);
      await expectInvalid(await signGewiswebToken(eddsa), 'ERR_JWKS_NO_MATCHING_KEY');
    });

    it('should fetch at most once per cooldown for unknown kids', async () => {
      await verifier.verify(await signGewiswebToken(eddsa));
      const attempt = async (kid: string) => expectInvalid(
        await signGewiswebToken({ ...eddsa, kid }), 'ERR_JWKS_NO_MATCHING_KEY',
      );

      await attempt('random-1');
      await attempt('random-2');
      expect(server.requests).to.equal(1);

      clock.tick(31 * 1000);
      await attempt('random-3');
      await attempt('random-4');
      expect(server.requests).to.equal(2);
    });
  });

  describe('unavailable keys', () => {
    const expectUnavailable = async (key: GewiswebTestKey = eddsa) => {
      await expect(verifier.verify(await signGewiswebToken(key))).to.be.rejectedWith(ExternalServiceError);
    };

    it('should report a failing or broken endpoint as an external failure', async () => {
      server.status = 500;
      await expectUnavailable();

      clock.tick(6 * 1000);
      server.status = 200;
      server.body = '<html>Not JSON</html>';
      await expectUnavailable();

      clock.tick(6 * 1000);
      server.body = '{"unexpected":true}';
      await expectUnavailable();
      expect(server.requests).to.equal(3);
    });

    it('should report an unreachable endpoint as an external failure', async () => {
      const stopped = new GewiswebKeyServer();
      await stopped.start();
      const { url } = stopped;
      await stopped.stop();

      verifier = new GewiswebTokenVerifier({ jwksUrl: url, audience: GEWISWEB_TEST_AUDIENCE });
      await expectUnavailable();
    });

    it('should wait before it fetches again, and then recover', async () => {
      server.status = 500;
      await expectUnavailable();
      await expectUnavailable();
      expect(server.requests).to.equal(1);

      clock.tick(6 * 1000);
      server.status = 200;
      await verifier.verify(await signGewiswebToken(eddsa));
      expect(server.requests).to.equal(2);
    });

    it('should keep accepting cached keys when a fetch for an unknown kid fails', async () => {
      await verifier.verify(await signGewiswebToken(eddsa));
      server.status = 500;
      clock.tick(31 * 1000);

      await expectUnavailable({ ...eddsa, kid: 'random' });
      await expectUnavailable({ ...eddsa, kid: 'random' });
      expect(server.requests).to.equal(2);
      await verifier.verify(await signGewiswebToken(eddsa));
    });
  });
});
