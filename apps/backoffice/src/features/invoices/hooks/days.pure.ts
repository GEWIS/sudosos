const PAYMENT_TERM_DAYS = 30;
const EARLIEST_DAY = '1900-01-01';

const AMSTERDAM = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Amsterdam',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function amsterdamWallClock(instant: Date): number {
  const parts = new Map(
    AMSTERDAM.formatToParts(instant).map((part) => [part.type, Number(part.value)]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? 0;
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
}

function amsterdamInstantIso(day: string, hour: number): string {
  const wallClock = Date.parse(`${day}T00:00:00.000Z`) + hour * 3_600_000;
  const offset = amsterdamWallClock(new Date(wallClock)) - wallClock;
  return new Date(wallClock - offset).toISOString();
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value < EARLIEST_DAY) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && utcDay(date) === value;
}

export function isoToDay(iso: string): string {
  return utcDay(new Date(amsterdamWallClock(new Date(iso))));
}

export function amsterdamToday(now: Date = new Date()): string {
  return isoToDay(now.toISOString());
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function addDays(day: string, n: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return utcDay(date);
}

export function dayStartIso(day: string): string {
  return amsterdamInstantIso(day, 0);
}

export function tillDayToExclusiveIso(day: string): string {
  return dayStartIso(addDays(day, 1));
}

export function invoiceDateToIso(day: string): string {
  return amsterdamInstantIso(day, 12);
}

export function dueDay(iso: string): string {
  return addDays(isoToDay(iso), PAYMENT_TERM_DAYS);
}

export function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(iso));
}

export function formatDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00.000Z`));
}
