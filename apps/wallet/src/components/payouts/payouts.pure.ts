import { sortStatusHistory, type PayoutErrorKey, type PayoutRequestStatusResponse } from '@sudosos/api';

const MESSAGE_KEYS = [
  'openRequestExists',
  'insufficientBalance',
  'depositPending',
  'invalidStateTransition',
  'maintenance',
  'pdfFailed',
] as const satisfies readonly PayoutErrorKey[];

export type PayoutMessageKey = (typeof MESSAGE_KEYS)[number] | 'generic';

export function payoutMessage(error: PayoutErrorKey): PayoutMessageKey {
  return MESSAGE_KEYS.find((key) => key === error) ?? 'generic';
}

interface Loadable<T> {
  data?: T;
  isError: boolean;
}

export type PayoutCardState = 'loading' | 'failed' | 'waiting' | 'nothing' | 'available';

export function payoutCardState(
  balance: Loadable<{ amount: { amount: number } }>,
  waiting: Loadable<object | null>,
): PayoutCardState {
  if (balance.isError || waiting.isError) return 'failed';
  if (!balance.data || waiting.data === undefined) return 'loading';
  if (waiting.data) return 'waiting';
  return balance.data.amount.amount > 0 ? 'available' : 'nothing';
}

export type TermsPayoutState = 'loading' | 'failed' | 'closing' | 'waiting' | 'choices' | 'debt' | 'contact';

export function termsPayoutState(
  eligible: boolean,
  balance: Loadable<{ amount: { amount: number } }>,
  waiting: Loadable<{ closeAccount: boolean } | null>,
): TermsPayoutState {
  if (!eligible) return 'contact';
  if (waiting.data) return waiting.data.closeAccount ? 'closing' : 'waiting';
  if (balance.isError || waiting.isError) return 'failed';
  if (!balance.data || waiting.data === undefined) return 'loading';
  const cents = balance.data.amount.amount;
  if (cents > 0) return 'choices';
  return cents < 0 ? 'debt' : 'contact';
}

export type PayoutPurpose = 'payout' | 'declineTerms' | 'closeAccount';

export type PayoutConsequence =
  | 'inactiveNow'
  | 'fullBalance'
  | 'byHand'
  | 'staysInactive'
  | 'keepsAccount'
  | 'closesAccount';

export function payoutConsequences(
  purpose: PayoutPurpose,
  { active, type }: { active: boolean; type?: string },
): PayoutConsequence[] {
  const consequences: PayoutConsequence[] = active ? ['inactiveNow'] : [];
  consequences.push('fullBalance', 'byHand');
  if (purpose === 'closeAccount') return [...consequences, 'closesAccount'];
  if (active && type === 'LOCAL_USER') consequences.push('staysInactive');
  if (purpose === 'declineTerms') consequences.push('keepsAccount');
  return consequences;
}

export function requestedByTreasurer(statuses: readonly PayoutRequestStatusResponse[], userId: number): boolean {
  const created = sortStatusHistory(statuses).find((status) => status.state === 'CREATED');
  return created?.changedBy !== undefined && created.changedBy.id !== userId;
}

export function formatPayoutMoment(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(iso));
}

export function formatPayoutDay(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
}
