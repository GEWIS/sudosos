import { matchQuery, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { pingQueryKey } from './generated/@tanstack/react-query.gen';
import { ApiError } from './http';

/**
 * Whether a failed query is worth another try. A 4xx will answer the same, and a 503 means
 * maintenance, which `GET /ping` reports.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 503 || (error.status >= 400 && error.status < 500))) {
    return false;
  }
  return failureCount < 2;
}

/**
 * Create the shared SudoSOS QueryClient.
 *
 * `staleTime` is `0` so balances, transactions and point-of-sale state never serve stale cache
 * entries. Queries for static configuration set their own `staleTime`.
 *
 * A `503` outside `GET /ping` rechecks maintenance without letting a failed probe trigger itself.
 * The session is kept: maintenance ends without signing in again.
 */
export function createSudososQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 503) {
      void client.invalidateQueries({ queryKey: pingQueryKey() });
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError(error, query) {
        if (!matchQuery({ queryKey: pingQueryKey() }, query)) onError(error);
      },
    }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 0,
        refetchOnWindowFocus: true,
        retry: shouldRetryQuery,
      },
      mutations: {
        retry: false,
      },
    },
  });
  return client;
}
