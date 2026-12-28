import { skipToken, useQuery } from '@tanstack/react-query';
import { getQuickBuy } from '../generated/sdk.gen';
import type { QuickBuyResponse } from '../generated/types.gen';
import { unwrap, type ApiError } from '../http';
import { asPerson, tillUserKey, type TillPerson } from './till-user';

export function useQuickBuy({ posId, person }: { posId: number; person: TillPerson | null }): {
  quickBuy: QuickBuyResponse | undefined;
  failed: boolean;
} {
  const { data, isError } = useQuery<QuickBuyResponse, ApiError>({
    queryKey: [...tillUserKey(person?.user.id ?? 0), 'quick-buy', posId],
    queryFn: person
      ? ({ signal }) =>
          unwrap(
            getQuickBuy({
              path: { id: person.user.id },
              query: { pointOfSaleId: posId },
              headers: asPerson(person),
              signal,
            }),
          )
      : skipToken,
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    networkMode: 'always',
  });
  return { quickBuy: data, failed: isError };
}
