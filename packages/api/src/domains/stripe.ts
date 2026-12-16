import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  depositMutation,
  getBalancesQueryKey,
  getStripeDepositReceiptOptions,
  getStripeDepositReceiptQueryKey,
  getStripePublicKeyOptions,
  getUsersFinancialMutationsQueryKey,
  getUsersProcessingDepositsOptions,
  getUsersProcessingDepositsQueryKey,
} from '../generated/@tanstack/react-query.gen';
import type { StripeDepositReceiptResponse } from '../generated/types.gen';
import { ApiError } from '../http';

export function useStripeConfig() {
  return useQuery({ ...getStripePublicKeyOptions(), retry: false, staleTime: 0 });
}

export function useProcessingDeposits(id: number) {
  return useQuery({
    ...getUsersProcessingDepositsOptions({ path: { id } }),
    retry: false,
    staleTime: 0,
  });
}

// Keep the recipient in the cache identity, not in the API path or query string.
export function receiptKey(walletId: number, depositId: number) {
  const [key] = getStripeDepositReceiptQueryKey({ path: { depositId } });
  const scoped = { ...key, walletId };
  return [scoped] satisfies [typeof key];
}

export function useRefreshWallet(id: number, depositId?: number) {
  const client = useQueryClient();
  return () => refreshWallet(client, id, depositId);
}

function refreshWallet(client: QueryClient, id: number, depositId?: number) {
  const keys = [
    getBalancesQueryKey(),
    getUsersProcessingDepositsQueryKey({ path: { id } }),
    getUsersFinancialMutationsQueryKey({ path: { id } }),
  ];
  const pending = keys.map((queryKey) => client.invalidateQueries({ queryKey }));
  if (depositId) pending.push(client.invalidateQueries({ queryKey: receiptKey(id, depositId) }));
  return Promise.all(pending).then(() => undefined);
}

export const createDepositOptions = (client: QueryClient, id: number) => ({
  ...depositMutation(),
  retry: false,
  gcTime: 0,
  networkMode: 'always' as const,
  onSettled: (data: { id: number } | undefined) => { void refreshWallet(client, id, data?.id); },
});

export function useCreateDeposit(id: number) {
  return useMutation(createDepositOptions(useQueryClient(), id));
}

export function outcome(receipt?: StripeDepositReceiptResponse) {
  if (receipt?.status === 'POSTED')
    return receipt.transferId && receipt.transferId > 0 ? 'POSTED' : 'PENDING';
  return receipt?.status ?? 'PENDING';
}

/** The keyed return view owns one deadline. Focus and refetches cannot extend it. */
export function useDepositReceipt(id: number, depositId: number) {
  const client = useQueryClient();
  const [until] = useState(() => Date.now() + 60_000);
  const [expired, setExpired] = useState(false);
  const query = useQuery({
    ...getStripeDepositReceiptOptions({ path: { depositId } }),
    queryKey: receiptKey(id, depositId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: ({ state }) => {
      const status = outcome(state.data?.id === depositId ? state.data : undefined);
      const error: unknown = state.error;
      const missing = error instanceof ApiError && error.status === 404;
      return !missing &&
        !expired &&
        Date.now() + 2000 < until &&
        (status === 'PENDING' || status === 'PROCESSING')
        ? 2000
        : false;
    },
  });
  const receipt = query.data?.id === depositId ? query.data : undefined;
  const status = outcome(receipt);
  const terminal = status !== 'PENDING' && status !== 'PROCESSING';
  useEffect(() => {
    if (terminal) {
      // The just-fetched receipt is authoritative. Refresh the other projections, not itself.
      refreshWallet(client, id);
      return;
    }
    const timer = setTimeout(() => setExpired(true), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [client, id, terminal, until]);
  return {
    receipt,
    receiptUpdatedAt: query.dataUpdatedAt,
    status,
    expired: expired && !terminal,
    unavailable: query.isError,
    checking: query.isFetching,
    refetch: query.refetch,
  };
}
