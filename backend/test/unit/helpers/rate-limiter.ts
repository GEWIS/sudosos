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
import RateLimiter from '../../../src/helpers/rate-limiter';
import { InvariantViolationError } from '../../../src/errors/invariant-violation-error';

describe('RateLimiter', (): void => {
  it('should allow calls up to the limit and report the remaining time after', () => {
    const limiter = new RateLimiter(2, 1000);

    expect(limiter.hit('key', 100)).to.equal(0);
    expect(limiter.hit('key', 200)).to.equal(0);
    expect(limiter.hit('key', 300)).to.equal(800);
    expect(limiter.hit('key', 700)).to.equal(400);
  });

  it('should allow the key again once the window has ended', () => {
    const limiter = new RateLimiter(1, 1000);

    expect(limiter.hit('key', 100)).to.equal(0);
    expect(limiter.hit('key', 600)).to.equal(500);
    expect(limiter.hit('key', 1100)).to.equal(0);
  });

  it('should keep keys independent', () => {
    const limiter = new RateLimiter(1, 1000);

    expect(limiter.hit('first', 100)).to.equal(0);
    expect(limiter.hit('second', 200)).to.equal(0);
    expect(limiter.hit('first', 300)).to.equal(800);
    expect(limiter.hit('second', 400)).to.equal(800);
  });

  it('should allow the key again after it is reset', () => {
    const limiter = new RateLimiter(1, 1000);

    expect(limiter.hit('key', 100)).to.equal(0);
    expect(limiter.hit('key', 200)).to.equal(900);

    limiter.reset('key');

    expect(limiter.hit('key', 300)).to.equal(0);
    expect(limiter.hit('key', 400)).to.equal(900);
  });

  it('should check whether a key is limited without recording a call', () => {
    const limiter = new RateLimiter(2, 1000);

    expect(limiter.check('key', 100)).to.equal(0);
    expect(limiter.hit('key', 100)).to.equal(0);
    expect(limiter.check('key', 200)).to.equal(0);
    expect(limiter.hit('key', 200)).to.equal(0);

    expect(limiter.check('key', 300)).to.equal(800);
    expect(limiter.check('key', 600)).to.equal(500);
    expect(limiter.check('key', 1100)).to.equal(0);
  });

  it('should decrement active counts and remove expired or empty entries', () => {
    const limiter = new RateLimiter(2, 1000);

    limiter.decrement('missing', 100);
    expect(limiter.hit('key', 100)).to.equal(0);
    expect(limiter.hit('key', 200)).to.equal(0);
    expect(limiter.check('key', 250)).to.equal(850);

    limiter.decrement('key', 300);
    expect(limiter.check('key', 300)).to.equal(0);
    expect(limiter.hit('key', 350)).to.equal(0);
    expect(limiter.hit('key', 400)).to.equal(700);

    limiter.decrement('key', 450);
    limiter.decrement('key', 460);
    expect(limiter.hit('key', 500)).to.equal(0);
    expect(limiter.hit('key', 600)).to.equal(0);

    limiter.decrement('key', 1600);
    expect(limiter.hit('key', 1600)).to.equal(0);
  });

  it('should evict expired entries and bound active keys to maxEntries', () => {
    const limiter = new RateLimiter(1, 1000, 2);

    expect(limiter.hit('first', 100)).to.equal(0);
    expect(limiter.hit('second', 200)).to.equal(0);
    expect(limiter.hit('third', 300)).to.equal(0);

    // 'first' was evicted as the oldest entry; 'second' and 'third' remain limited.
    expect(limiter.check('first', 350)).to.equal(0);
    expect(limiter.check('second', 350)).to.equal(850);
    expect(limiter.check('third', 350)).to.equal(950);

    // Once expired, new entries evict expired ones rather than newer active entries.
    expect(limiter.hit('fourth', 1250)).to.equal(0);
    expect(limiter.check('third', 1250)).to.equal(50);
    expect(limiter.check('fourth', 1250)).to.equal(1000);
  });

  it('should reject invalid constructor arguments', () => {
    expect(() => new RateLimiter(0, 1000)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(-1, 1000)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1.5, 1000)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(Number.NaN, 1000)).to.throw(InvariantViolationError);

    expect(() => new RateLimiter(1, 0)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1, -100)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1, Number.POSITIVE_INFINITY)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1, Number.NaN)).to.throw(InvariantViolationError);

    expect(() => new RateLimiter(1, 1000, 0)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1, 1000, -5)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1, 1000, 2.5)).to.throw(InvariantViolationError);
    expect(() => new RateLimiter(1, 1000, Number.NaN)).to.throw(InvariantViolationError);
  });
});
