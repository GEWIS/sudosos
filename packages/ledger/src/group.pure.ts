import type { LedgerEntry, UnreadableEntry } from './describe.pure';

type Described = LedgerEntry | UnreadableEntry;

export interface DayGroup {
  day: string;
  label: 'today' | 'yesterday' | 'date';
  entries: Described[];
}

function dayOf(date: Date, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function previousDay(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10);
}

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
