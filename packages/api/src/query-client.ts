import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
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
 * Any `503` re-checks `GET /ping`, so screens that show maintenance mode update without a reload.
 * The session is kept: maintenance ends without signing in again.
 */
export function createSudososQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 503) {
      void client.invalidateQueries({ queryKey: pingQueryKey() });
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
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
