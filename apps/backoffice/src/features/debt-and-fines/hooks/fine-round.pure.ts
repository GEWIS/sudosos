import { DEBTOR_USER_TYPES, type DebtorUserType, type FineRoundCandidate } from '@sudosos/api';
import type {} from '@tanstack/react-router';
import { z } from 'zod';
import { amsterdamLocalToIso, debtErrorKey, isoToAmsterdamLocal, sumCents } from './debt.pure';

export interface FineRoundOutcome {
  readonly skippedCount: number;
  readonly unsentWarningIds: readonly number[];
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    fineRoundOutcome?: FineRoundOutcome;
  }
}

const NO_OUTCOME: FineRoundOutcome = { skippedCount: 0, unsentWarningIds: [] };

const outcomeSchema = z.object({
  fineRoundOutcome: z.object({
    skippedCount: z.number().int().nonnegative(),
    unsentWarningIds: z.array(z.number().int().positive()),
  }),
});

export function readFineRoundOutcome(state: unknown): FineRoundOutcome {
  const parsed = outcomeSchema.safeParse(state);
  return parsed.success ? parsed.data.fineRoundOutcome : NO_OUTCOME;
}

export interface FineRoundDatesDraft {
  previousDate: string | null;
  measurementDate: string | null;
  userTypes: readonly DebtorUserType[];
}

export const UNTOUCHED_DATES: FineRoundDatesDraft = {
  previousDate: null,
  measurementDate: null,
  userTypes: DEBTOR_USER_TYPES,
};

export function previousDateText(draft: FineRoundDatesDraft, newestRoundAt: string | null): string {
  return draft.previousDate ?? (newestRoundAt ? isoToAmsterdamLocal(newestRoundAt) : '');
}

export function previousDateIso(text: string, newestRoundAt: string | null): string | null {
  return newestRoundAt !== null && text === isoToAmsterdamLocal(newestRoundAt)
    ? newestRoundAt
    : amsterdamLocalToIso(text);
}

export function fineRoundDatesSchema(newestRoundAt: string | null, now: number) {
  return z
    .object({
      previousDate: z.string().transform((text, context) => {
        const iso = previousDateIso(text, newestRoundAt);
        if (iso === null) {
          context.addIssue({ code: 'custom', message: 'required' });
          return z.NEVER;
        }
        if (iso === newestRoundAt) return iso;
        if (Date.parse(iso) >= now) {
          context.addIssue({ code: 'custom', message: 'notPast' });
          return z.NEVER;
        }
        if (newestRoundAt !== null && Date.parse(iso) < Date.parse(newestRoundAt)) {
          context.addIssue({ code: 'custom', message: 'beforeNewest' });
          return z.NEVER;
        }
        return iso;
      }),
      measurementDate: z
        .string()
        .nullable()
        .transform((text, context) => {
          if (text === null) return null;
          const iso = amsterdamLocalToIso(text);
          if (iso !== null && Date.parse(iso) <= now) return iso;
          context.addIssue({ code: 'custom', message: iso === null ? 'required' : 'future' });
          return z.NEVER;
        }),
      userTypes: z.array(z.enum(['MEMBER', 'LOCAL_USER'])).min(1, 'noTypes'),
    })
    .refine(
      ({ previousDate, measurementDate }) =>
        measurementDate === null || Date.parse(measurementDate) > Date.parse(previousDate),
      { path: ['measurementDate'], message: 'notAfterPrevious' },
    );
}

export type PreviousDateError = 'required' | 'notPast' | 'beforeNewest';

export type MeasurementDateError = 'required' | 'future' | 'notAfterPrevious';

export interface FineRoundDatesErrors {
  previousDate?: PreviousDateError;
  measurementDate?: MeasurementDateError;
  userTypes?: 'noTypes';
}

export interface FineRoundDates {
  previousDate: string;
  measurementDate: string | null;
  userTypes: DebtorUserType[];
}

export function checkFineRoundDates(
  draft: FineRoundDatesDraft,
  newestRoundAt: string | null,
  now: number,
): { dates: FineRoundDates } | { errors: FineRoundDatesErrors } {
  const parsed = fineRoundDatesSchema(newestRoundAt, now).safeParse({
    previousDate: previousDateText(draft, newestRoundAt),
    measurementDate: draft.measurementDate,
    userTypes: [...draft.userTypes],
  });
  if (parsed.success) return { dates: parsed.data };
  const { fieldErrors } = z.flattenError(parsed.error);
  return {
    errors: {
      previousDate: fieldErrors.previousDate?.[0] as PreviousDateError | undefined,
      measurementDate: fieldErrors.measurementDate?.[0] as MeasurementDateError | undefined,
      userTypes: fieldErrors.userTypes ? 'noTypes' : undefined,
    },
  };
}

export function mergeExcludedIds(
  excludedIds: ReadonlySet<number>,
  tableRows: readonly { id: number }[],
  tableExcludedIds: ReadonlySet<number>,
): ReadonlySet<number> {
  const merged = new Set(excludedIds);
  for (const { id } of tableRows) {
    if (tableExcludedIds.has(id)) merged.add(id);
    else merged.delete(id);
  }
  return merged;
}

export interface FineRoundPlan {
  fineUserIds: number[];
  warnUserIds: number[];
  totalCents: number;
}

export function planFineRound(
  candidates: {
    fined: readonly FineRoundCandidate[];
    warned: readonly FineRoundCandidate[];
  },
  excludedIds: ReadonlySet<number>,
): FineRoundPlan {
  const included = ({ id }: FineRoundCandidate) => !excludedIds.has(id);
  const fined = candidates.fined.filter(included);
  return {
    fineUserIds: fined.map(({ id }) => id),
    warnUserIds: candidates.warned.filter(included).map(({ id }) => id),
    totalCents: sumCents(fined.map(({ fineAmount }) => fineAmount)),
  };
}

export type FineRoundFailure = 'alreadyHandedOut' | 'refused' | 'unknown';

export function fineRoundFailure(error: unknown): FineRoundFailure {
  const key = debtErrorKey(error);
  if (key === 'FINES_ALREADY_HANDED_OUT') return 'alreadyHandedOut';
  return key === 'network' ? 'unknown' : 'refused';
}
