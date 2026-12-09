import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './http';

/**
 * Create the shared SudoSOS QueryClient.
 *
 * Financial safety default: `staleTime` is `0` so balances, transactions, and
 * POS state never serve silently stale cache entries.
 */
export function createSudososQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 0,
        refetchOnWindowFocus: true,
        retry(failureCount, error) {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
            return false;
          }
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}
