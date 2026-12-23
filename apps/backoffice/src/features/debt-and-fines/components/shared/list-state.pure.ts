import type { DebtListState } from './DebtListCard';

export function listState(query: { data: unknown; isError: boolean }): DebtListState {
  if (query.data !== undefined) return 'loaded';
  return query.isError ? 'error' : 'loading';
}
