const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_KEY = /^(\d{4})-(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function validDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseMonthKey(monthKey: string): { year: number; month: number } | undefined {
  const match = MONTH_KEY.exec(monthKey);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return undefined;
  return { year, month };
}

export function formatIsoDateForDisplay(iso: string | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!validDate(year, month, day)) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function localTodayIso(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function monthKeyOfIso(iso: string | undefined): string | undefined {
  if (!formatIsoDateForDisplay(iso)) return undefined;
  return iso!.slice(0, 7);
}

export function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`;
}

export function monthLabel(monthKey: string, locale: string): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, 1)).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function weekdayLabels(locale: string): string[] {
  const monday = new Date(Date.UTC(2024, 0, 1));
  return Array.from({ length: 7 }, (_, index) =>
    new Date(monday.getTime() + index * DAY_MS).toLocaleDateString(locale, {
      weekday: 'short',
      timeZone: 'UTC',
    }),
  );
}

export interface CalendarDayCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

export function monthCalendar(monthKey: string): CalendarDayCell[] {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return [];
  const firstOfMonth = Date.UTC(parsed.year, parsed.month - 1, 1);
  const firstWeekday = (new Date(firstOfMonth).getUTCDay() + 6) % 7;
  const gridStart = firstOfMonth - firstWeekday * DAY_MS;
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart + index * DAY_MS);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    return {
      iso: `${year}-${pad2(month)}-${pad2(day)}`,
      day,
      inMonth: year === parsed.year && month === parsed.month,
    };
  });
}

export function normalizeDateRange(first: string, second: string): { since: string; until: string } {
  return first <= second ? { since: first, until: second } : { since: second, until: first };
}
