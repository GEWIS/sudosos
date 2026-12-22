import { useUsersList, type UserResponse } from '@sudosos/api';
import { INVOICABLE_USER_TYPES } from './forms.pure';
import { recipientName } from './recipient.pure';

const MATCHES_PER_TYPE = 10;

export interface RecipientSearch {
  matches: UserResponse[];
  truncated: boolean;
  status: 'idle' | 'loading' | 'error' | 'ready';
  retry: () => void;
}

function useMatchesOfType(search: string, type: (typeof INVOICABLE_USER_TYPES)[number]) {
  return useUsersList({ page: 1, pageSize: MATCHES_PER_TYPE, search, type, deleted: false }, search !== '');
}

export function useRecipientSearch(search: string): RecipientSearch {
  const [member, localUser, localAdmin, invoice] = INVOICABLE_USER_TYPES;
  const queries = [
    useMatchesOfType(search, member),
    useMatchesOfType(search, localUser),
    useMatchesOfType(search, localAdmin),
    useMatchesOfType(search, invoice),
  ];
  const matches = queries
    .flatMap((query) => query.data?.records ?? [])
    .sort((a, b) => recipientName(a).localeCompare(recipientName(b)));

  let status: RecipientSearch['status'] = 'idle';
  if (search !== '') {
    if (queries.every((query) => query.data)) status = 'ready';
    else status = queries.some((query) => query.isFetching) ? 'loading' : 'error';
  }

  const truncated = queries.some((query) => query.data && query.data._pagination.count > query.data.records.length);

  return {
    matches,
    truncated,
    status,
    retry: () => queries.forEach((query) => void query.refetch()),
  };
}
