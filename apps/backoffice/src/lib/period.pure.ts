export const AMSTERDAM_TIME_ZONE = 'Europe/Amsterdam';

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const AFTER_MIDNIGHT_MS = 1;

const AMSTERDAM_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: AMSTERDAM_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export interface PeriodBounds {
  fromDate?: string;
  tillDate?: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toLocalDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function parseLocalDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const day = value.trim();
  const match = LOCAL_DATE.exec(day);
  if (!match) return undefined;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return toLocalDate(date) === day ? day : undefined;
}

export function parseInstant(value: unknown): string | undefined {
  if (typeof value !== 'string' || !INSTANT.test(value.trim())) return undefined;
  const date = new Date(value.trim());
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function parsePeriodEdge(value: unknown): string | undefined {
  return parseLocalDate(value) ?? parseInstant(value);
}

function amsterdamWallMs(instantMs: number): number {
  const parts = AMSTERDAM_PARTS.formatToParts(new Date(instantMs));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
}

export function amsterdamDayStartIso(day: string): string | undefined {
  const valid = parseLocalDate(day);
  if (!valid) return undefined;
  const utcMidnight = Date.parse(`${valid}T00:00:00.000Z`);
  const guess = utcMidnight - (amsterdamWallMs(utcMidnight) - utcMidnight);
  const offset = amsterdamWallMs(guess) - guess;
  return new Date(utcMidnight - offset).toISOString();
}

export function amsterdamDayOf(instant: string | Date): string | undefined {
  const ms = new Date(instant).getTime();
  return Number.isNaN(ms) ? undefined : toLocalDate(new Date(amsterdamWallMs(ms)));
}

export function periodEdgeDay(edge: string | undefined): string | undefined {
  if (edge === undefined) return undefined;
  const instant = parseInstant(edge);
  return instant ? amsterdamDayOf(instant) : parseLocalDate(edge);
}

export function shiftLocalDate(day: string, days: number): string | undefined {
  const valid = parseLocalDate(day);
  if (!valid) return undefined;
  const date = new Date(`${valid}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return toLocalDate(date);
}

function dayStart(day: string | undefined, afterMidnightMs: number): string | undefined {
  const start = day === undefined ? undefined : amsterdamDayStartIso(day);
  return start === undefined ? undefined : new Date(Date.parse(start) + afterMidnightMs).toISOString();
}

function periodBounds(
  since: string | undefined,
  until: string | undefined,
  afterMidnightMs: number,
): PeriodBounds {
  const dayAfterUntil = until === undefined ? undefined : shiftLocalDate(until, 1);
  return {
    fromDate: parseInstant(since) ?? dayStart(since, afterMidnightMs),
    tillDate: parseInstant(until) ?? dayStart(dayAfterUntil, afterMidnightMs),
  };
}

export function dateRangeBounds(since?: string, until?: string): PeriodBounds {
  return periodBounds(since, until, 0);
}

export function transferPeriodBounds(since?: string, until?: string): PeriodBounds {
  return periodBounds(since, until, AFTER_MIDNIGHT_MS);
}
