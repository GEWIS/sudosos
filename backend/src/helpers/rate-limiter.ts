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
 * Fixed-window rate limiter. Counts live in this process, so with several
 * processes the limit applies to each process separately.
 *
 * @module internal/helpers
 */

import { InvariantViolationError } from '../errors/invariant-violation-error';

/** Default cap on distinct tracked keys per limiter instance. */
export const DEFAULT_MAX_ENTRIES = 10_000;

/**
 * Counts calls per key in a fixed window of `windowMs` milliseconds.
 */
export default class RateLimiter {
  private windows = new Map<string, { count: number, resetAt: number }>();

  public constructor(
    private limit: number,
    private windowMs: number,
    private maxEntries = DEFAULT_MAX_ENTRIES,
  ) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new InvariantViolationError('RateLimiter limit must be a positive integer.');
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new InvariantViolationError('RateLimiter windowMs must be a positive finite number.');
    }
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new InvariantViolationError('RateLimiter maxEntries must be a positive integer.');
    }
  }

  private evictExpired(now: number): void {
    // Entries share a fixed window, so insertion order matches `resetAt` under monotonic clocks.
    for (const [storedKey, window] of this.windows) {
      if (window.resetAt <= now) {
        this.windows.delete(storedKey);
      } else {
        break;
      }
    }
  }

  /**
   * Returns the milliseconds until the window ends when `key` is already at
   * the limit at `now`, or `0` when another call is allowed. Does not record a
   * call or extend the window.
   */
  public check(key: string, now = Date.now()): number {
    const current = this.windows.get(key);
    if (!current || current.resetAt <= now || current.count < this.limit) return 0;
    return current.resetAt - now;
  }

  /**
   * Record one call for `key` at `now` and return the milliseconds until the
   * window ends when the call is refused, or `0` when it is allowed. A refused
   * call does not extend the window.
   */
  public hit(key: string, now = Date.now()): number {
    this.evictExpired(now);

    let current = this.windows.get(key);
    if (current && current.resetAt <= now) {
      this.windows.delete(key);
      current = undefined;
    }

    if (!current) {
      while (this.windows.size >= this.maxEntries) {
        const oldest = this.windows.keys().next().value;
        if (oldest === undefined) break;
        this.windows.delete(oldest);
      }
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    if (current.count >= this.limit) return current.resetAt - now;

    current.count += 1;
    return 0;
  }

  /**
   * Refund one recorded call for `key` at `now`, deleting the entry when its
   * count drops to zero or its window has already ended.
   */
  public decrement(key: string, now = Date.now()): void {
    const current = this.windows.get(key);
    if (!current) return;
    if (current.resetAt <= now || current.count <= 1) {
      this.windows.delete(key);
    } else {
      current.count -= 1;
    }
  }

  /**
   * Forget the count for `key`, so its next call starts a fresh window.
   */
  public reset(key: string): void {
    this.windows.delete(key);
  }
}
