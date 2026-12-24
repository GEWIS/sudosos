import type { UserSearchResponse } from '@sudosos/api';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const RECENT_MINUTES = 10;
const WARM_MINUTES = 60;
const HOURS_PAST_MIDNIGHT = 12;

export type RecencyTier = 'hot' | 'warm' | 'today' | 'old';

export function fullName({
  firstName,
  lastName,
}: {
  firstName?: string;
  lastName?: string;
}): string {
  return [firstName, lastName].filter(Boolean).join(' ');
}

export function mayBuy({ acceptedToS }: Pick<UserSearchResponse, 'acceptedToS'>): boolean {
  return acceptedToS !== 'NOT_ACCEPTED';
}

function minutesSince(createdAt: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(createdAt)) / MINUTE_MS));
}

function daysSince(createdAt: string, now: number): number {
  const startOfDay = (moment: number) => new Date(moment).setHours(0, 0, 0, 0);
  return Math.round((startOfDay(now) - startOfDay(Date.parse(createdAt))) / DAY_MS);
}

export function isRecent(createdAt: string, now: number): boolean {
  return minutesSince(createdAt, now) < RECENT_MINUTES;
}

export function recencyTier(createdAt: string, now: number): RecencyTier {
  const minutes = minutesSince(createdAt, now);
  if (minutes < RECENT_MINUTES) return 'hot';
  if (minutes < WARM_MINUTES) return 'warm';
  if (daysSince(createdAt, now) < 1) return 'today';
  return 'old';
}

export function saleAge(createdAt: string, now: number, language: string): string {
  const locale = language === 'nl' ? 'nl-NL' : 'en-GB';
  const ago = (count: number, unit: Intl.RelativeTimeFormatUnit) =>
    new Intl.RelativeTimeFormat(locale, {
      numeric: 'auto',
      style: unit === 'minute' ? 'short' : 'long',
    }).format(-count, unit);

  const minutes = minutesSince(createdAt, now);
  if (minutes < 1) return ago(0, 'second');
  if (minutes < 60) return ago(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  const days = daysSince(createdAt, now);
  if (days < 1 || hours < HOURS_PAST_MIDNIGHT) return ago(hours, 'hour');
  if (days < 7) return ago(days, 'day');
  if (days < 30) return ago(Math.floor(days / 7), 'week');
  if (days < 365) return ago(Math.floor(days / 30), 'month');
  return ago(Math.floor(days / 365), 'year');
}
