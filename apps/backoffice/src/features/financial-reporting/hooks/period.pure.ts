import { parseLocalDate, shiftLocalDate } from '../../../lib/period.pure';

export interface Period {
  since: string;
  until: string;
}

export interface PeriodDescription {
  fiscalYear?: number;
  month?: string;
  isWholeFiscalYear: boolean;
}

const FIRST_FISCAL_YEAR = 2023;
const FISCAL_YEAR_FIRST_MONTH = 7;

export function fiscalYearOf(day: string): number {
  const [year, month] = day.split('-').map(Number) as [number, number];
  return month >= FISCAL_YEAR_FIRST_MONTH ? year + 1 : year;
}

export function fiscalYearLabel(fiscalYear: number): string {
  return `${fiscalYear - 1}/${fiscalYear}`;
}

export function fiscalYearPeriod(fiscalYear: number): Period {
  return { since: `${fiscalYear - 1}-07-01`, until: `${fiscalYear}-06-30` };
}

export function fiscalYearsUntil(today: string): number[] {
  const current = fiscalYearOf(today);
  return Array.from({ length: Math.max(1, current - FIRST_FISCAL_YEAR + 1) }, (_, index) => current - index);
}

export function monthPeriod(month: string): Period {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const firstOfNext = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
  return { since: `${month}-01`, until: shiftLocalDate(firstOfNext, -1)! };
}

export function monthsOfFiscalYear(fiscalYear: number, today: string): string[] {
  const { since } = fiscalYearPeriod(fiscalYear);
  const [year, month] = since.split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, index) =>
    new Date(Date.UTC(year, month - 1 + index, 1)).toISOString().slice(0, 7),
  ).filter((key) => key <= today.slice(0, 7));
}

export function describePeriod({ since, until }: Period): PeriodDescription {
  const fiscalYear = fiscalYearOf(since);
  if (fiscalYear !== fiscalYearOf(until)) return { isWholeFiscalYear: false };
  const year = fiscalYearPeriod(fiscalYear);
  const month = since.slice(0, 7);
  return {
    fiscalYear,
    month: since === `${month}-01` && until === monthPeriod(month).until ? month : undefined,
    isWholeFiscalYear: since === year.since && until === year.until,
  };
}

export function parsePeriod(since: unknown, until: unknown, today: string): Period {
  const [first, last] = [parseLocalDate(since), parseLocalDate(until)];
  if (first === undefined || last === undefined || first > last || first > today) {
    return fiscalYearPeriod(fiscalYearOf(today));
  }
  return { since: first, until: last };
}
