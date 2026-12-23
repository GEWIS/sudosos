import type { DebtReport, DebtReportKind, DebtReportRange, PdfVersionResponse } from '@sudosos/api';
import { z } from 'zod';
import { amsterdamLocalToIso, isoToAmsterdamLocal, type DebtErrorKey } from './debt.pure';

export const REPORT_ROUTE = {
  fines: '/debt-and-fines/reports/fines/$reportId',
  administrativeCosts: '/debt-and-fines/reports/administrative-costs/$reportId',
} as const satisfies Record<DebtReportKind, string>;

export interface ReportPeriodDraft {
  from: string | null;
  until: string | null;
}

export const UNTOUCHED_PERIOD: ReportPeriodDraft = { from: null, until: null };

export type ReportPeriodProblem = 'incomplete' | 'future' | 'reversed';

export function lastReportEnd(
  reports: readonly Pick<DebtReport, 'toDate' | 'cancelledAt'>[],
): string | null {
  const ends = reports.filter(({ cancelledAt }) => !cancelledAt).map(({ toDate }) => toDate);
  return ends.reduce<string | null>(
    (last, end) => (last === null || Date.parse(end) > Date.parse(last) ? end : last),
    null,
  );
}

export function reportFromText(draft: ReportPeriodDraft, lastEnd: string | null): string {
  return draft.from ?? (lastEnd ? isoToAmsterdamLocal(lastEnd) : '');
}

export function checkReportPeriod(
  draft: ReportPeriodDraft,
  lastEnd: string | null,
  now: number,
): { range: DebtReportRange } | { problem: ReportPeriodProblem } {
  const from = reportFromText(draft, lastEnd);
  const fromDate =
    lastEnd !== null && from === isoToAmsterdamLocal(lastEnd) ? lastEnd : amsterdamLocalToIso(from);
  const toDate =
    draft.until === null
      ? new Date(Math.floor(now / 1000) * 1000).toISOString()
      : amsterdamLocalToIso(draft.until);
  if (fromDate === null || toDate === null) return { problem: 'incomplete' };
  if (Date.parse(toDate) > now) return { problem: 'future' };
  if (Date.parse(fromDate) >= Date.parse(toDate)) return { problem: 'reversed' };
  return { range: { fromDate, toDate } };
}

export const referenceFormSchema = z.object({
  reference: z.string().trim().min(1, 'required').max(255, 'tooLong'),
});

export type ReferenceFormValues = z.infer<typeof referenceFormSchema>;

export interface NumberedPdfVersion extends PdfVersionResponse {
  version: number;
}

export function numberPdfVersions(versions: readonly PdfVersionResponse[]): NumberedPdfVersion[] {
  return [...versions]
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id)
    .map((version, index) => ({ ...version, version: index + 1 }))
    .reverse();
}

export function isAlreadyCancelled(error: DebtErrorKey): boolean {
  return error === 'FINE_REPORT_CANCELLED' || error === 'COST_REPORT_CANCELLED';
}
