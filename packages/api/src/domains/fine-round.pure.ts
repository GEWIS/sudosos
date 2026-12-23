import type { BaseUserResponse, DineroObject, UserToFineResponse } from '../generated/types.gen';

export interface FineRoundCandidate {
  id: number;
  user: BaseUserResponse;
  previousBalance: DineroObject | null;
  currentBalance: DineroObject;
  fineAmount: DineroObject;
}

function toCandidate(
  { id, fineAmount, balances }: UserToFineResponse,
  datesQueried: 'now' | 'previousAndNow',
): FineRoundCandidate[] {
  const previous = datesQueried === 'previousAndNow' ? balances[0] : undefined;
  const current = balances[datesQueried === 'previousAndNow' ? 1 : 0];
  if (!current) return [];
  return [
    {
      id,
      user: {
        id,
        firstName: current.firstName,
        lastName: current.lastName,
        nickname: current.nickname,
      },
      previousBalance: previous?.amount ?? null,
      currentBalance: current.amount,
      fineAmount,
    },
  ];
}

export function splitFineRound(
  inDebtNow: readonly UserToFineResponse[],
  inDebtOnBothDates: readonly UserToFineResponse[],
): { fined: FineRoundCandidate[]; warned: FineRoundCandidate[] } {
  const finedIds = new Set(inDebtOnBothDates.map(({ id }) => id));
  return {
    fined: inDebtOnBothDates.flatMap((entry) => toCandidate(entry, 'previousAndNow')),
    warned: inDebtNow
      .filter(({ id }) => !finedIds.has(id))
      .flatMap((entry) => toCandidate(entry, 'now')),
  };
}
