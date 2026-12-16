import { matchQuery, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { pingQueryKey } from './generated/@tanstack/react-query.gen';
import { ApiError } from './http';

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 503 || (error.status >= 400 && error.status < 500))) {
    return false;
  }
  return failureCount < 2;
}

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
