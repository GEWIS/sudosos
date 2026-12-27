import { decodeSudososToken } from '@sudosos/api';

export type TokenRemainingParts =
  | { state: 'unknown' }
  | { state: 'expired' }
  | { state: 'valid'; days: number; hours: number; minutes: number };

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

export function tokenRemainingParts(
  expSeconds: number | undefined,
  nowMs: number,
): TokenRemainingParts {
  if (expSeconds === undefined || !Number.isFinite(expSeconds)) {
    return { state: 'unknown' };
  }
  const remainingSeconds = Math.max(0, Math.floor((expSeconds * 1000 - nowMs) / 1000));
  if (remainingSeconds === 0) {
    return { state: 'expired' };
  }
  const totalMinutes = Math.floor(remainingSeconds / 60);
  const days = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const hours = Math.floor((totalMinutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  return { state: 'valid', days, hours, minutes };
}

export function formatTokenRemaining(expSeconds: number | undefined, nowMs: number): string {
  const parts = tokenRemainingParts(expSeconds, nowMs);
  if (parts.state === 'unknown') return 'Unknown';
  if (parts.state === 'expired') return 'Expired';
  if (parts.days > 0) return `${parts.days}d ${parts.hours}h`;
  if (parts.hours > 0) return `${parts.hours}h ${parts.minutes}m`;
  if (parts.minutes > 0) return `${parts.minutes}m`;
  return '< 1m';
}

export function formatTokenExpiry(
  expSeconds: number | undefined,
  locale: string,
): string | null {
  if (expSeconds === undefined || !Number.isFinite(expSeconds)) {
    return null;
  }
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(expSeconds * 1000));
}

export function formatTimeOfDay(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
}

export function readTokenExpiry(token: string | null): number | undefined {
  if (token === null) return undefined;
  try {
    const { exp } = decodeSudososToken(token);
    return typeof exp === 'number' && Number.isFinite(exp) ? exp : undefined;
  } catch {
    return undefined;
  }
}

export function formatOwnerName(owner: { firstName: string; lastName?: string }): string {
  return [owner.firstName, owner.lastName].filter(Boolean).join(' ').trim();
}
