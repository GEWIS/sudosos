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
import { Request } from 'express';
import Config from '../../../src/config';
import { limitableAddress } from '../../../src/helpers/client-address';

describe('limitableAddress', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalTrustProxyHops = process.env.TRUST_PROXY_HOPS;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.TRUST_PROXY_HOPS;
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalTrustProxyHops === undefined) {
      delete process.env.TRUST_PROXY_HOPS;
    } else {
      process.env.TRUST_PROXY_HOPS = originalTrustProxyHops;
    }
    Config.reset();
  });

  it('should return undefined when the request has no address', () => {
    expect(limitableAddress({ ip: undefined } as Request)).to.be.undefined;
  });

  it('should keep an IPv4 address as is', () => {
    expect(limitableAddress({ ip: '192.0.2.10' } as Request)).to.equal('192.0.2.10');
  });

  it('should count an IPv4-mapped address as the IPv4 address', () => {
    expect(limitableAddress({ ip: '::ffff:192.0.2.10' } as Request)).to.equal('192.0.2.10');
    expect(limitableAddress({ ip: '::FFFF:192.0.2.10' } as Request)).to.equal('192.0.2.10');
  });

  it('should reduce IPv6 addresses to their /64 prefix', () => {
    const first = limitableAddress({ ip: '2001:db8:1:2::1' } as Request);
    const second = limitableAddress({ ip: '2001:db8:1:2:ffff:ffff:ffff:ffff' } as Request);
    const expanded = limitableAddress({ ip: '2001:db8:1:2:0:0:0:1' } as Request);
    const other = limitableAddress({ ip: '2001:db8:1:3::1' } as Request);

    expect(first).to.equal('2001:db8:1:2::/64');
    expect(second).to.equal(first);
    expect(expanded).to.equal(first);
    expect(other).to.not.equal(first);
  });

  it('should handle :: compression and the loopback address', () => {
    expect(limitableAddress({ ip: '::1' } as Request)).to.equal('0:0:0:0::/64');
    expect(limitableAddress({ ip: '2001:db8::1' } as Request)).to.equal('2001:db8:0:0::/64');
    expect(limitableAddress({ ip: '2001:db8:0:0:1:2:3:4' } as Request)).to.equal('2001:db8:0:0::/64');
  });

  it('should count an embedded IPv4 suffix as two 16-bit IPv6 groups', () => {
    const embedded = limitableAddress({ ip: '::1:2:3:4:192.0.2.10' } as Request);
    const hexForm = limitableAddress({ ip: '::1:2:3:4:c000:020a' } as Request);

    expect(embedded).to.equal('0:0:1:2::/64');
    expect(embedded).to.equal(hexForm);
    expect(limitableAddress({ ip: '2001:db8:1:2:3:4:192.0.2.10' } as Request)).to.equal('2001:db8:1:2::/64');
    expect(limitableAddress({ ip: '64:ff9b::192.0.2.10' } as Request)).to.equal('64:ff9b:0:0::/64');
  });

  it('should skip the address limit in production without TRUST_PROXY_HOPS', () => {
    process.env.NODE_ENV = 'production';

    expect(limitableAddress({ ip: '192.0.2.10' } as Request)).to.be.undefined;

    process.env.TRUST_PROXY_HOPS = '1';
    expect(limitableAddress({ ip: '192.0.2.10' } as Request)).to.equal('192.0.2.10');
  });
});
