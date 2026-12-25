import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  getPublicPaymentRequestOptions,
  getPublicPaymentRequestQueryKey,
  getStripePublicKeyOptions,
  startPaymentRequestPublicMutation,
} from '../generated/@tanstack/react-query.gen';
import type { PublicPaymentRequestResponse } from '../generated/types.gen';
import { CHECKOUT_STATE_QUERY_ID } from '../session-queries';
import { untilExpiry } from './payment-requests';

export const PAYMENT_WATCH_MS = 60_000;
const PAYMENT_WATCH_INTERVAL_MS = 2_000;
const STRIPE_KEY_FRESH_MS = 60_000;

export type CheckoutState = 'open' | 'processing' | 'succeeded';

export interface PublicCheckout {
  attempt: string;
  read: () => Promise<CheckoutState>;
}

export function publicPaymentRequestOptions(uuid: string) {
  return {
    ...getPublicPaymentRequestOptions({ path: { id: uuid } }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

function isAwaitingMoney(state: CheckoutState | undefined, request: PublicPaymentRequestResponse | undefined) {
  if (state !== 'processing' && state !== 'succeeded') return false;
  return request?.status !== 'PAID' && request?.status !== 'CANCELLED';
}

export function usePublicPayment(uuid: string, checkout?: PublicCheckout) {
  const client = useQueryClient();
  const attempt = checkout?.attempt;
  const [watchedAttempt, setWatchedAttempt] = useState<string>();
  const isWatchOver = attempt !== undefined && watchedAttempt === attempt;
  const options = publicPaymentRequestOptions(uuid);

  const outcome = useQuery({
    queryKey: [{ _id: CHECKOUT_STATE_QUERY_ID, uuid, attempt }],
    queryFn: () => checkout!.read(),
    enabled: checkout !== undefined,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    refetchInterval: ({ state }) =>
      state.data === 'processing' && !isWatchOver && isAwaitingMoney(state.data, client.getQueryData(options.queryKey))
        ? PAYMENT_WATCH_INTERVAL_MS
        : false,
  });
  const request = useQuery({
    ...options,
    refetchInterval: ({ state }) =>
      isAwaitingMoney(outcome.data, state.data)
        ? !isWatchOver && PAYMENT_WATCH_INTERVAL_MS
        : untilExpiry(state.data ? [state.data] : []),
  });
  const isUnderway = isAwaitingMoney(outcome.data, request.data);

  useEffect(() => {
    if (!isUnderway || attempt === undefined) return;
    const timer = setTimeout(() => setWatchedAttempt(attempt), PAYMENT_WATCH_MS);
    return () => clearTimeout(timer);
  }, [attempt, isUnderway]);

  return {
    request,
    checkoutState: outcome.data,
    isUnderway,
    isWatchOver,
    isCheckFailed: outcome.isError,
    isChecking: outcome.isFetching || request.isFetching,
    check: () => Promise.all([checkout && outcome.refetch(), request.refetch()]).then(() => undefined),
  };
}

export const startPublicPaymentOptions = (client: QueryClient, uuid: string) => ({
  ...startPaymentRequestPublicMutation(),
  retry: false,
  gcTime: 0,
  networkMode: 'always' as const,
  onSettled: () => {
    void client.invalidateQueries({ queryKey: getPublicPaymentRequestQueryKey({ path: { id: uuid } }) });
  },
});

export function useStartPublicPayment(uuid: string) {
  return useMutation(startPublicPaymentOptions(useQueryClient(), uuid));
}

export function useLoadStripePublicKey() {
  const client = useQueryClient();
  return async () => {
    const config = await client.fetchQuery({
      ...getStripePublicKeyOptions(),
      retry: false,
      staleTime: STRIPE_KEY_FRESH_MS,
    });
    return config.publicKey;
  };
}
