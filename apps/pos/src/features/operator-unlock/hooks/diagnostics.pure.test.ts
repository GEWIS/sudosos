import { describe, expect, it } from 'vitest';
import {
  formatOwnerName,
  formatTokenExpiry,
  formatTokenRemaining,
  readTokenExpiry,
  tokenRemainingParts,
} from './diagnostics.pure';

const NOW_MS = Date.UTC(2026, 11, 24, 12, 0, 0);
const NOW_SEC = Math.floor(NOW_MS / 1000);
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function makeJwt(payload: object): string {
  const encode = (value: string) =>
    Buffer.from(value, 'utf8').toString('base64url');
  return `${encode('{"alg":"none"}')}.${encode(JSON.stringify(payload))}.sig`;
}

describe('tokenRemainingParts', () => {
  it('returns unknown when exp is undefined or non-finite', () => {
    expect(tokenRemainingParts(undefined, NOW_MS)).toEqual({ state: 'unknown' });
    expect(tokenRemainingParts(Number.NaN, NOW_MS)).toEqual({ state: 'unknown' });
    expect(tokenRemainingParts(Number.POSITIVE_INFINITY, NOW_MS)).toEqual({ state: 'unknown' });
  });

  it('returns expired when exp is in the past, equal to now, or under one second away', () => {
    expect(tokenRemainingParts(NOW_SEC - 10, NOW_MS)).toEqual({ state: 'expired' });
    expect(tokenRemainingParts(NOW_SEC, NOW_MS)).toEqual({ state: 'expired' });
    expect(tokenRemainingParts(NOW_SEC + 1, NOW_MS + 500)).toEqual({ state: 'expired' });
  });

  it('splits remaining time into days, hours, and minutes', () => {
    expect(tokenRemainingParts(NOW_SEC + 14 * DAY + 23 * HOUR + 45 * MINUTE, NOW_MS)).toEqual({
      state: 'valid',
      days: 14,
      hours: 23,
      minutes: 45,
    });
    expect(tokenRemainingParts(NOW_SEC + 2 * HOUR + 15 * MINUTE, NOW_MS)).toEqual({
      state: 'valid',
      days: 0,
      hours: 2,
      minutes: 15,
    });
    expect(tokenRemainingParts(NOW_SEC + 30, NOW_MS)).toEqual({
      state: 'valid',
      days: 0,
      hours: 0,
      minutes: 0,
    });
  });
});

describe('formatTokenRemaining', () => {
  it('formats days and hours, hours and minutes, minutes, sub-minute, expired, and unknown', () => {
    expect(formatTokenRemaining(NOW_SEC + 14 * DAY + 23 * HOUR + 59, NOW_MS)).toBe('14d 23h');
    expect(formatTokenRemaining(NOW_SEC + 2 * HOUR + 15 * MINUTE, NOW_MS)).toBe('2h 15m');
    expect(formatTokenRemaining(NOW_SEC + 12 * MINUTE, NOW_MS)).toBe('12m');
    expect(formatTokenRemaining(NOW_SEC + 45, NOW_MS)).toBe('< 1m');
    expect(formatTokenRemaining(NOW_SEC - 1, NOW_MS)).toBe('Expired');
    expect(formatTokenRemaining(undefined, NOW_MS)).toBe('Unknown');
  });
});

describe('formatTokenExpiry', () => {
  it('returns null when exp is undefined or non-finite', () => {
    expect(formatTokenExpiry(undefined, 'en')).toBeNull();
    expect(formatTokenExpiry(Number.NaN, 'nl')).toBeNull();
  });

  it('formats a valid epoch second timestamp using Intl.DateTimeFormat', () => {
    const exp = NOW_SEC + 3 * DAY;
    const expectedEn = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(exp * 1000));
    const expectedNl = new Intl.DateTimeFormat('nl', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(exp * 1000));

    expect(formatTokenExpiry(exp, 'en')).toBe(expectedEn);
    expect(formatTokenExpiry(exp, 'nl')).toBe(expectedNl);
  });
});

describe('readTokenExpiry', () => {
  it('returns exp from a valid JWT and undefined for null, malformed, or claimless tokens', () => {
    expect(readTokenExpiry(null)).toBeUndefined();
    expect(readTokenExpiry('not-a-jwt')).toBeUndefined();
    expect(readTokenExpiry(makeJwt({ sub: '1' }))).toBeUndefined();
    expect(readTokenExpiry(makeJwt({ exp: 'invalid' }))).toBeUndefined();
    expect(readTokenExpiry(makeJwt({ exp: NOW_SEC + DAY }))).toBe(NOW_SEC + DAY);
  });
});

describe('formatOwnerName', () => {
  it('joins first and last name and omits blank parts', () => {
    expect(formatOwnerName({ firstName: 'Borrelcommissie', lastName: '' })).toBe('Borrelcommissie');
    expect(formatOwnerName({ firstName: 'Anna', lastName: 'Jansen' })).toBe('Anna Jansen');
    expect(formatOwnerName({ firstName: 'GEWIS' })).toBe('GEWIS');
  });
});
