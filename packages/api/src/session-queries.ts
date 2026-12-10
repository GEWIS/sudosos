import type { QueryKey } from '@tanstack/react-query';
import {
  getGewisWebPublicQueryKey,
  getLatestTermsOfServiceQueryKey,
  pingQueryKey,
} from './generated/@tanstack/react-query.gen';

const SESSION_INDEPENDENT_QUERY_IDS: ReadonlySet<string> = new Set([
  pingQueryKey()[0]._id,
  getLatestTermsOfServiceQueryKey()[0]._id,
  getGewisWebPublicQueryKey()[0]._id,
]);

export function isSessionScopedQuery(queryKey: QueryKey): boolean {
  const [first] = queryKey;
  const id = typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
  return typeof id !== 'string' || !SESSION_INDEPENDENT_QUERY_IDS.has(id);
}
