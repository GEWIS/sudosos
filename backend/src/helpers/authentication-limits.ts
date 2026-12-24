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
 * Process-wide rate limiters for the authentication endpoints. Counts are
 * shared by every controller that guards the same secret, and live per process.
 *
 * @module internal/helpers
 */

import crypto from 'node:crypto';
import { Request, Response } from 'express';
import { Logger } from 'log4js';
import Config from '../config';
import RateLimiter from './rate-limiter';
import { limitableAddress } from './client-address';
import { AuthErrorResponse, sendError } from '../controller/response/error-response';

/** Window shared by the per-address and per-account credential limits. */
export const CREDENTIAL_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
/** Ten wrong tries per account and address leaves room for typos but stops guessing. */
export const ACCOUNT_ATTEMPT_LIMIT = 10;
/**
 * PINs have only 10,000 values, so a user gets five tries across all tills. That lets someone at
 * a till block the PIN of another user, who can still sign in with a card, barcode or QR code.
 */
export const PIN_ATTEMPT_LIMIT = 5;
export const PIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
/** Thirty failed scans per minute per till stops a runaway reader without blocking valid checkouts. */
export const SCAN_ATTEMPT_LIMIT = 30;
/** A scan limit resets every minute so a busy till recovers quickly. */
export const SCAN_ATTEMPT_WINDOW_MS = 60 * 1000;
/** Reset mails are expensive and can flood an inbox; existing per-user cooldown and cap still apply. */
export const RESET_REQUEST_LIMIT = 10;
/** Reset requests use the same 15-minute window as the credential attempts. */
export const RESET_REQUEST_WINDOW_MS = 15 * 60 * 1000;

export type CredentialKind = 'local' | 'ldap' | 'key' | 'reset-token';

interface AuthenticationLimiters {
  address: RateLimiter;
  account: RateLimiter;
  pin: RateLimiter;
  scan: RateLimiter;
  resetRequest: RateLimiter;
}

let limiters: AuthenticationLimiters | undefined;
function getLimiters(): AuthenticationLimiters {
  limiters ??= {
    address: new RateLimiter(Config.get().auth.attemptsPerAddress, CREDENTIAL_ATTEMPT_WINDOW_MS),
    account: new RateLimiter(ACCOUNT_ATTEMPT_LIMIT, CREDENTIAL_ATTEMPT_WINDOW_MS),
    pin: new RateLimiter(PIN_ATTEMPT_LIMIT, PIN_ATTEMPT_WINDOW_MS),
    scan: new RateLimiter(SCAN_ATTEMPT_LIMIT, SCAN_ATTEMPT_WINDOW_MS),
    resetRequest: new RateLimiter(RESET_REQUEST_LIMIT, RESET_REQUEST_WINDOW_MS),
  };
  return limiters;
}

function accountKey(kind: CredentialKind, account: string, address: string | undefined): string {
  // Hash the JSON tuple so long attacker-supplied account names stay fixed size and never sit in memory.
  const payload = address == null
    ? JSON.stringify([kind, account])
    : JSON.stringify([kind, account, address]);
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function sendTooManyRequests(
  res: Response,
  logger: Logger,
  event: string,
  retryAfterMs: number,
  context: Record<string, string | number> = {},
): void {
  res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
  logger.warn(event, { ...context, retryAfterMs });
  sendError<AuthErrorResponse>(res, 429, 'TOO_MANY_REQUESTS', 'Too many attempts. Try again later.');
}

/**
 * Forgets all authentication attempt counts, so tests can start clean.
 */
export function resetAuthenticationLimits(): void {
  limiters = undefined;
}

/**
 * Counts one password, key, LDAP or reset-token attempt before the secret is
 * verified. Checks the per-account limit before the per-address limit so a
 * locked account does not burn a shared NAT address budget. Returns the
 * milliseconds until the window ends when it is refused, or `0` when allowed.
 */
export function hitCredentialAttempt(
  req: Request,
  kind: CredentialKind,
  account: string | number,
): number {
  const current = getLimiters();
  const address = limitableAddress(req);
  const normalizedAccount = String(account).trim().toLowerCase();
  const key = accountKey(kind, normalizedAccount, address);
  const now = Date.now();

  const accountRetryAfterMs = current.account.check(key, now);
  if (accountRetryAfterMs > 0) return accountRetryAfterMs;

  if (address != null) {
    const addressRetryAfterMs = current.address.check(address, now);
    if (addressRetryAfterMs > 0) return addressRetryAfterMs;
  }

  current.account.hit(key, now);
  if (address != null) {
    current.address.hit(address, now);
  }
  return 0;
}

/**
 * Forgets the per-account attempts and refunds one per-address attempt after a
 * successful sign-in, so only failed attempts accumulate and busy shared
 * addresses are not locked out by valid logins.
 */
export function clearCredentialAttempt(
  req: Request,
  kind: CredentialKind,
  account: string | number,
): void {
  const current = getLimiters();
  const address = limitableAddress(req);
  const normalizedAccount = String(account).trim().toLowerCase();
  current.account.reset(accountKey(kind, normalizedAccount, address));
  if (address != null) {
    current.address.decrement(address);
  }
}

/**
 * Checks the per-address and per-account credential limits and answers `429`
 * when either is exceeded. Returns whether the caller may continue.
 */
export function enforceCredentialAttempt(
  req: Request,
  res: Response,
  logger: Logger,
  event: string,
  kind: CredentialKind,
  account: string | number,
): boolean {
  const retryAfterMs = hitCredentialAttempt(req, kind, account);
  if (retryAfterMs <= 0) return true;
  sendTooManyRequests(res, logger, event, retryAfterMs, { kind });
  return false;
}

/**
 * Checks the per-address limit on password reset requests and answers `429`
 * when it is exceeded. The attempt is skipped when the address is unknown.
 */
export function enforceResetRequestAttempt(
  req: Request,
  res: Response,
  logger: Logger,
  event: string,
): boolean {
  const address = limitableAddress(req);
  if (address == null) return true;
  const retryAfterMs = getLimiters().resetRequest.hit(address);
  if (retryAfterMs <= 0) return true;
  sendTooManyRequests(res, logger, event, retryAfterMs);
  return false;
}

/**
 * Checks the PIN limit for a target user and answers `429` when it is exceeded.
 */
export function enforcePinAttempt(
  userId: number,
  res: Response,
  logger: Logger,
  event: string,
): boolean {
  const retryAfterMs = getLimiters().pin.hit(String(userId));
  if (retryAfterMs <= 0) return true;
  sendTooManyRequests(res, logger, event, retryAfterMs, { userId });
  return false;
}

/**
 * Forgets the failed PIN attempts for a target user after a successful sign-in.
 */
export function clearPinAttempts(userId: number): void {
  getLimiters().pin.reset(String(userId));
}

/**
 * Checks whether the failed NFC and EAN scan limit for a till is exceeded and
 * answers `429` if so, without recording an attempt. Call `recordFailedScanAttempt`
 * when a scan does not match an active authenticator.
 */
export function enforceScanAttempt(
  posId: number,
  res: Response,
  logger: Logger,
  event: string,
): boolean {
  const retryAfterMs = getLimiters().scan.check(String(posId));
  if (retryAfterMs <= 0) return true;
  sendTooManyRequests(res, logger, event, retryAfterMs, { posId });
  return false;
}

/**
 * Records one failed NFC or EAN scan against the till's scan limit.
 */
export function recordFailedScanAttempt(posId: number): void {
  getLimiters().scan.hit(String(posId));
}
