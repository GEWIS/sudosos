const DAY_MS = 86_400_000;
const EARLIEST_YEAR = 1900;

const pad = (value: number) => String(value).padStart(2, '0');

function dayOf(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function checkedDay(year: number, month: number, day: number): string | null {
  if (year < EARLIEST_YEAR) return null;
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  const time = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isNaN(time) || dayOf(time) !== iso ? null : iso;
}

export function parseTime(text: string): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${pad(Number(match[1]))}:${match[2]}`;
}

export function parseDateText(text: string, withTime: boolean): string | null {
  const [dayText = '', timeText, ...rest] = text.trim().split(/[\sT]+/);
  if (rest.length > 0 || (timeText !== undefined) !== withTime) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayText);
  const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(dayText);
  const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
  if (!parts) return null;
  const day = checkedDay(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  if (day === null || !withTime) return day;
  const time = parseTime(timeText!);
  return time === null ? null : `${day}T${time}`;
}

export function formatDateText(value: string): string {
  if (!value) return '';
  const [day = '', time] = value.split('T');
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}${time ? ` ${time}` : ''}`;
}

export function shiftDays(day: string, count: number): string {
  return dayOf(Date.parse(`${day}T00:00:00.000Z`) + count * DAY_MS);
}

export function shiftMonths(day: string, count: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const lastDate = new Date(Date.UTC(year, month + count, 0)).getUTCDate();
  return dayOf(Date.UTC(year, month - 1 + count, Math.min(date, lastDate)));
}

export function monthDays(day: string): string[] {
  const first = `${day.slice(0, 7)}-01`;
  const weekday = (new Date(`${first}T00:00:00.000Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => shiftDays(first, index - weekday));
}

export function formatDay(
  day: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00.000Z`),
  );
}
