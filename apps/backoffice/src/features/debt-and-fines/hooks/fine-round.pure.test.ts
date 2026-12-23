import { ApiError, type FineRoundCandidate } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  checkFineRoundDates,
  fineRoundFailure,
  mergeExcludedIds,
  planFineRound,
  readFineRoundOutcome,
  UNTOUCHED_DATES,
} from './fine-round.pure';

const NEWEST = '2026-03-01T12:34:56.789Z';
const NOW = Date.parse('2026-03-08T12:00:00.000Z');

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

function candidate(id: number, fine: number): FineRoundCandidate {
  return {
    id,
    user: { id, firstName: 'Person', lastName: String(id) },
    previousBalance: euros(-1000),
    currentBalance: euros(-1000),
    fineAmount: euros(fine),
  };
}

describe('previous measurement date', () => {
  const check = (previousDate: string | null, newest: string | null = NEWEST) =>
    checkFineRoundDates({ ...UNTOUCHED_DATES, previousDate }, newest, NOW);

  it('keeps the seconds of the newest round when the shown minute is unchanged', () => {
    expect(check(null)).toMatchObject({ dates: { previousDate: NEWEST } });
    expect(check('2026-03-01T13:34')).toMatchObject({ dates: { previousDate: NEWEST } });
  });

  it('reads another moment as Amsterdam time', () => {
    expect(check('2026-03-02T10:00')).toMatchObject({
      dates: { previousDate: '2026-03-02T09:00:00.000Z' },
    });
  });

  it('refuses a missing, future or too early date', () => {
    expect(check(null, null)).toEqual({ errors: { previousDate: 'required' } });
    expect(check('')).toEqual({ errors: { previousDate: 'required' } });
    expect(check('2026-03-08T13:00')).toEqual({ errors: { previousDate: 'notPast' } });
    expect(check('2026-03-01T13:33')).toEqual({ errors: { previousDate: 'beforeNewest' } });
  });

  it('measures now unless another moment is chosen', () => {
    const measure = (measurementDate: string | null) =>
      checkFineRoundDates({ ...UNTOUCHED_DATES, measurementDate }, NEWEST, NOW);
    expect(measure(null)).toMatchObject({ dates: { measurementDate: null } });
    expect(measure('2026-03-05T10:00')).toMatchObject({
      dates: { measurementDate: '2026-03-05T09:00:00.000Z' },
    });
    expect(measure('2026-03-08T13:00')).toMatchObject({
      dates: { measurementDate: '2026-03-08T12:00:00.000Z' },
    });
    expect(measure('')).toEqual({ errors: { measurementDate: 'required' } });
    expect(measure('2026-03-08T13:01')).toEqual({ errors: { measurementDate: 'future' } });
    expect(measure('2026-03-01T13:34')).toEqual({
      errors: { measurementDate: 'notAfterPrevious' },
    });
  });

  it('needs at least one account type', () => {
    expect(checkFineRoundDates({ ...UNTOUCHED_DATES, userTypes: [] }, NEWEST, NOW)).toEqual({
      errors: { userTypes: 'noTypes' },
    });
  });
});

describe('choosing people', () => {
  it('leaves unchecked people out of the fines, the warnings and the total', () => {
    const plan = planFineRound(
      {
        fined: [candidate(1, 100), candidate(2, 400), candidate(3, 500)],
        warned: [candidate(4, 200), candidate(5, 100)],
      },
      new Set([2, 5]),
    );
    expect(plan).toEqual({ fineUserIds: [1, 3], warnUserIds: [4], totalCents: 600 });
  });

  it('changes one table without touching the choices in the other', () => {
    const fined = [{ id: 1 }, { id: 2 }];
    expect(mergeExcludedIds(new Set([1, 9]), fined, new Set())).toEqual(new Set([9]));
    expect(mergeExcludedIds(new Set([9]), fined, new Set([1, 2]))).toEqual(new Set([1, 2, 9]));
  });
});

describe('fineRoundFailure', () => {
  it('only claims that nothing happened when the server refused', () => {
    expect(fineRoundFailure(new ApiError(409, 'x', { code: 'FINES_ALREADY_HANDED_OUT' }))).toBe(
      'alreadyHandedOut',
    );
    expect(fineRoundFailure(new ApiError(500, 'x'))).toBe('refused');
    for (const lost of [new TypeError('Failed to fetch'), new ApiError(0, 'Failed to fetch')]) {
      expect(fineRoundFailure(lost)).toBe('unknown');
    }
  });
});

describe('readFineRoundOutcome', () => {
  it('ignores missing or damaged history state', () => {
    const none = { skippedCount: 0, unsentWarningIds: [] };
    expect(readFineRoundOutcome(undefined)).toEqual(none);
    expect(readFineRoundOutcome({ fineRoundOutcome: { skippedCount: '2' } })).toEqual(none);
    const outcome = { skippedCount: 2, unsentWarningIds: [4] };
    expect(readFineRoundOutcome({ key: 'a', fineRoundOutcome: outcome })).toEqual(outcome);
  });
});
