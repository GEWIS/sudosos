import type { TillSummary } from '@sudosos/api';

export type PairableTill = TillSummary;

export function preselectedTillId(tills: readonly PairableTill[]): string {
  const [only, ...others] = tills;
  return only && others.length === 0 ? String(only.id) : '';
}
