import { userFullName } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';
import { describePeriod, fiscalYearLabel, type Period } from './period.pure';

type Translate = (key: string, options: Record<string, string>) => string;

export function formatDay(day: string, locale: string): string {
  return formatInstantDay(`${day}T12:00:00.000Z`, locale);
}

export function formatInstantDay(instant: string, locale: string): string {
  return new Date(instant).toLocaleDateString(locale, {
    dateStyle: 'medium',
    timeZone: AMSTERDAM_TIME_ZONE,
  });
}

export function formatInstant(instant: string, locale: string): string {
  return new Date(instant).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: AMSTERDAM_TIME_ZONE,
  });
}

export function formatMonth(month: string, locale: string): string {
  return new Date(`${month}-15T12:00:00.000Z`).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
  });
}

export function accountName(user: { id: number; firstName: string; lastName: string }): string {
  return userFullName(user);
}

export function periodTitle(period: Period, t: Translate, locale: string): string {
  const { fiscalYear, month, isWholeFiscalYear } = describePeriod(period);
  if (isWholeFiscalYear) return t('period.fiscalYear', { year: fiscalYearLabel(fiscalYear!) });
  if (month) return formatMonth(month, locale);
  return t('period.range', {
    since: formatDay(period.since, locale),
    until: formatDay(period.until, locale),
  });
}
