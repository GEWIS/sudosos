import type { LedgerEntry, UnreadableEntry } from './describe.pure';

type Described = LedgerEntry | UnreadableEntry;

export interface DayGroup {
  /** `YYYY-MM-DD` in the time zone, or `''` for dateless entries that precede every dated one. */
  day: string;
  label: 'today' | 'yesterday' | 'date';
  entries: Described[];
}

/** The calendar day of `date` in `timeZone`, as `YYYY-MM-DD`. */
function dayOf(date: Date, timeZone: string | undefined): string {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** The calendar day before `day`, computed on the calendar so it never depends on a zone's offset. */
function previousDay(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10);
}

/**
 * Groups entries by local calendar day, keeping the given order. An entry without a date joins the group of the
 * entry before it, so it keeps its place in the list.
 */
export function groupByDay(entries: Described[], now: Date, timeZone?: string): DayGroup[] {
  const today = dayOf(now, timeZone);
  const yesterday = previousDay(today);
  const groups: DayGroup[] = [];

  for (const entry of entries) {
    const time = entry.date === undefined ? Number.NaN : new Date(entry.date).getTime();
    const day = Number.isNaN(time) ? undefined : dayOf(new Date(time), timeZone);
    const current = groups.at(-1);
    if (current !== undefined && (day === undefined || day === current.day)) {
      current.entries.push(entry);
      continue;
    }
    const resolved = day ?? '';
    groups.push({
      day: resolved,
      label: resolved === today ? 'today' : resolved === yesterday ? 'yesterday' : 'date',
      entries: [entry],
    });
  }
  return groups;
}
