import type { Dinero, DineroObjectResponse, UserResponse } from '@gewis/sudosos-client';
import i18n from '@/utils/i18nUtils';

const t = i18n.global.t;

export function formatDateTime(date: Date): string {
  const daysOfWeek: Array<string> = [
    t('common.time.sunday'),
    t('common.time.monday'),
    t('common.time.tuesday'),
    t('common.time.wednesday'),
    t('common.time.thursday'),
    t('common.time.friday'),
    t('common.time.saturday'),
  ];

  const day = parseTime(date.getDate());
  const monthIndex = parseTime(date.getMonth() + 1);
  const year = date.getFullYear().toString();
  const dayOfWeek = daysOfWeek[date.getDay()];
  return `${day}-${monthIndex}-${year} (${dayOfWeek})`;
}

function parseTime(value: number): string {
  return value.toString().padStart(2, '0');
}

/**
 * A timestamp down to the minute, for logs where the order within a day matters.
 */
export function formatDateTimeShort(date: Date): string {
  const day = parseTime(date.getDate());
  const month = parseTime(date.getMonth() + 1);
  const hours = parseTime(date.getHours());
  const minutes = parseTime(date.getMinutes());
  return `${day}-${month}-${date.getFullYear()} ${hours}:${minutes}`;
}

export function dateToTimeString(date: Date, withSeconds = true): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return withSeconds ? `${time}:${pad(date.getSeconds())}` : time;
}

export function formatDateAndTime(value: string | Date): string {
  const date = new Date(value);
  return `${formatDateTime(date)} ${dateToTimeString(date, false)}`;
}

export function formatPrice(value: Dinero, isNegative?: boolean): string {
  if (isNegative) {
    return ((value.amount / 100) * -1).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
  } else {
    return (value.amount / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
  }
}

export function toDineroResponse(amount: number): DineroObjectResponse {
  return { amount, currency: 'EUR', precision: 2 };
}

export function formatDineroObject(dinero: DineroObjectResponse, isNegative?: boolean): string {
  const amount = dinero.amount / 10 ** dinero.precision;
  const value = isNegative ? -amount : amount;
  return value.toLocaleString('nl-NL', { style: 'currency', currency: dinero.currency || 'EUR' });
}

export function formatDateFromString(date: string | undefined) {
  if (!date) return '';
  return date.split('T')[0];
}

export function fullName(user: UserResponse) {
  return user.lastName ? user.firstName + ' ' + user.lastName : user.firstName;
}

export function formatTimeSince(startDate: Date, now: Date) {
  const diff = now.getTime() - startDate.getTime();
  const diffInSeconds = Math.floor(diff / 1000);
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  const diffInHours = Math.floor(diffInMinutes / 60);
  const diffInDays = Math.floor(diffInHours / 24);

  if (diffInDays > 365) {
    return Math.floor(diffInDays / 365) + t('common.time.yearsAgo');
  } else if (diffInDays > 0) {
    return diffInDays + t('common.time.daysAgo');
  } else if (diffInHours > 0) {
    return diffInHours + t('common.time.hoursAgo');
  } else if (diffInMinutes > 0) {
    return diffInMinutes + t('common.time.minutesAgo');
  } else if (diffInSeconds > 0) {
    return diffInSeconds + t('common.time.secondsAgo');
  } else {
    return t('common.time.justNow');
  }
}

export function formatFineTimeSince(startDate: Date, now: Date) {
  const diff = now.getTime() - startDate.getTime();
  const diffInDays = Math.floor(diff / (24 * 60 * 60 * 1000));

  if (diff <= 0) {
    return '';
  } else if (diffInDays == 0) {
    return t('common.time.today');
  } else if (diffInDays == 1) {
    return t('common.time.yesterday');
  } else {
    return diffInDays + t('common.time.daysAgo');
  }
}

export function isDineroObject(value: unknown): value is DineroObjectResponse {
  return typeof value === 'object' && value !== null && 'amount' in value && 'currency' in value;
}

/**
 * A readable form of an arbitrary recorded value: a Dinero amount formats as currency,
 * an array joins its stringified members, everything else falls back to JSON.
 */
export function stringify(value: unknown): string {
  if (isDineroObject(value)) return formatDineroObject(value);
  if (Array.isArray(value)) return value.map(stringify).join(', ');
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}
