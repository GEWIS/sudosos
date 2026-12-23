/**
 * Stored reports cover whole days in Dutch time and have an exclusive end.
 */
const TIME_ZONE = 'Europe/Amsterdam';

const dutchTime = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function dutchParts(date: Date): Record<string, string> {
  return Object.fromEntries(dutchTime.formatToParts(date).map(({ type, value }) => [type, value]));
}

/**
 * The instant at which the given day starts in the Netherlands. A day past the end of the month rolls over.
 */
function dutchMidnight(year: number, month: number, day: number): Date {
  const utcMidnight = Date.UTC(year, month, day);
  // Clocks change after midnight UTC, so the offset at this instant is also the one at Dutch midnight.
  const p = dutchParts(new Date(utcMidnight));
  const wallClock = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(utcMidnight - (wallClock - utcMidnight));
}

/**
 * The bounds to request a report for the days picked in a date picker, the last day included.
 */
export function toReportPeriod(firstDay: Date, lastDay: Date) {
  return {
    fromDate: dutchMidnight(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate()).toISOString(),
    toDate: dutchMidnight(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1).toISOString(),
  };
}

function formatDutchDay(date: Date): string {
  const { year, month, day } = dutchParts(date);
  return `${year}-${month}-${day}`;
}

/**
 * The first and last day of a report period, from the bounds as the API returns them.
 */
export function formatReportPeriod(fromDate: string, toDate: string): string {
  return `${formatDutchDay(new Date(fromDate))} – ${formatDutchDay(new Date(Date.parse(toDate) - 1))}`;
}
