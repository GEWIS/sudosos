import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  approvePayoutRequestMutation,
  cancelPayoutRequestMutation,
  createPayoutRequestMutation,
  denyPayoutRequestMutation,
  getAllPayoutRequestsOptions,
  getSinglePayoutRequestOptions,
  getUsersPayoutRequestsOptions,
} from '../generated/@tanstack/react-query.gen';
import { downloadPayoutRequestPdf } from '../generated/sdk.gen';
import type { BasePayoutRequestResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import { payoutErrorKey, type PayoutErrorKey } from './payout-requests.pure';

export type PayoutRequestState = NonNullable<BasePayoutRequestResponse['status']>;

export const PAYOUT_REQUESTS_PAGE_SIZE = 20;

export interface PayoutRequestsListParams {
  page: number;
  pageSize?: number;
  status?: readonly PayoutRequestState[];
  requestedById?: number;
  approvedById?: number;
  fromDate?: string;
  tillDate?: string;
}

export interface DownloadPayoutRequestPdfVariables {
  id: number;
}

const PAYOUT_MUTATION_QUERY_IDS = [
  'getAllPayoutRequests',
  'getSinglePayoutRequest',
  'getUsersPayoutRequests',
  'getIndividualUser',
  'getAllUsers',
  'getBalanceId',
  'getBalances',
] as const;

const PAYOUT_CREATE_AFFECTED_QUERY_IDS = [
  ...PAYOUT_MUTATION_QUERY_IDS,
  'getUsersProcessingDeposits',
  'getUsersPaymentRequests',
  'getAllPaymentRequests',
  'getSinglePaymentRequest',
] as const;

const PAYOUT_APPROVE_AFFECTED_QUERY_IDS = [
  ...PAYOUT_CREATE_AFFECTED_QUERY_IDS,
  'getAllBalance',
  'calculateTotalBalances',
  'getUsersFinancialMutations',
  'getAllTransfers',
  'getSingleTransfer',
  'getUsersTransfers',
  'getTransferSummary',
  'getTransferAggregate',
] as const;

function invalidateIds(client: QueryClient, ids: readonly string[]) {
  return Promise.all(ids.map((id) => client.invalidateQueries({ queryKey: [{ _id: id }] })));
}

function isConflictRefreshError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

function mayHaveBeenCreated(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

export function payoutRequestsListOptions(params: PayoutRequestsListParams) {
  const pageSize = params.pageSize ?? PAYOUT_REQUESTS_PAGE_SIZE;
  const status = params.status && params.status.length > 0 ? [...params.status] : undefined;
  return {
    ...getAllPayoutRequestsOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        status,
        requestedById: params.requestedById,
        approvedById: params.approvedById,
        fromDate: params.fromDate,
        tillDate: params.tillDate,
      },
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function usePayoutRequestsList(params: PayoutRequestsListParams, enabled = true) {
  return useQuery({ ...payoutRequestsListOptions(params), enabled });
}

export function payoutRequestDetailOptions(id: number) {
  return {
    ...getSinglePayoutRequestOptions({ path: { id } }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function usePayoutRequest(id: number, enabled = true) {
  return useQuery({ ...payoutRequestDetailOptions(id), enabled });
}

export function ownPayoutRequestsOptions(userId: number, { page }: { page: number }) {
  return {
    ...getUsersPayoutRequestsOptions({
      path: { id: userId },
      query: { take: PAYOUT_REQUESTS_PAGE_SIZE, skip: (page - 1) * PAYOUT_REQUESTS_PAGE_SIZE },
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function useOwnPayoutRequests(userId: number, params: { page: number }, enabled = true) {
  return useQuery({ ...ownPayoutRequestsOptions(userId, params), enabled });
}

export function ownOpenPayoutRequestOptions(userId: number) {
  return {
    ...getUsersPayoutRequestsOptions({
      path: { id: userId },
      query: { status: ['CREATED'], take: 1, skip: 0 },
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    select: (page: { records: BasePayoutRequestResponse[] }) => page.records[0] ?? null,
  };
}

export function useOwnOpenPayoutRequest(userId: number, enabled = true) {
  return useQuery({ ...ownOpenPayoutRequestOptions(userId), enabled });
}

export const createPayoutRequestOptions = (client: QueryClient) => ({
  ...createPayoutRequestMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, PAYOUT_CREATE_AFFECTED_QUERY_IDS),
  onError: (error: unknown) => {
    if (isConflictRefreshError(error) || mayHaveBeenCreated(error)) {
      return invalidateIds(client, PAYOUT_CREATE_AFFECTED_QUERY_IDS);
    }
    return undefined;
  },
});

export function useCreatePayoutRequest() {
  return useMutation(createPayoutRequestOptions(useQueryClient()));
}

export const approvePayoutRequestOptions = (client: QueryClient, id: number) => ({
  ...approvePayoutRequestMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, PAYOUT_APPROVE_AFFECTED_QUERY_IDS),
  onError: (error: unknown) => {
    if (isConflictRefreshError(error)) {
      return invalidateIds(client, PAYOUT_MUTATION_QUERY_IDS);
    }
    return undefined;
  },
});

export function useApprovePayoutRequest(id: number) {
  return useMutation(approvePayoutRequestOptions(useQueryClient(), id));
}

export const denyPayoutRequestOptions = (client: QueryClient, id: number) => ({
  ...denyPayoutRequestMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, PAYOUT_MUTATION_QUERY_IDS),
  onError: (error: unknown) => {
    if (isConflictRefreshError(error)) {
      return invalidateIds(client, PAYOUT_MUTATION_QUERY_IDS);
    }
    return undefined;
  },
});

export function useDenyPayoutRequest(id: number) {
  return useMutation(denyPayoutRequestOptions(useQueryClient(), id));
}

export const cancelPayoutRequestOptions = (client: QueryClient, id: number) => ({
  ...cancelPayoutRequestMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, PAYOUT_MUTATION_QUERY_IDS),
  onError: (error: unknown) => {
    if (isConflictRefreshError(error)) {
      return invalidateIds(client, PAYOUT_MUTATION_QUERY_IDS);
    }
    return undefined;
  },
});

export function useCancelPayoutRequest(id: number) {
  return useMutation(cancelPayoutRequestOptions(useQueryClient(), id));
}

export const downloadPayoutRequestPdfOptions = () => ({
  mutationFn: async ({ id }: DownloadPayoutRequestPdfVariables): Promise<Blob> => {
    const { data } = await downloadPayoutRequestPdf({
      path: { id },
      parseAs: 'blob',
      throwOnError: true,
    });
    return data;
  },
  retry: false,
  networkMode: 'always' as const,
});

export function useDownloadPayoutRequestPdf() {
  return useMutation(downloadPayoutRequestPdfOptions());
}

export interface PayoutPdfControl {
  download: (id: number) => Promise<void>;
  pending: boolean;
  error: PayoutErrorKey | null;
}

function saveFile(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  return url;
}

export function usePayoutPdf(): PayoutPdfControl {
  const mutation = useDownloadPayoutRequestPdf();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PayoutErrorKey | null>(null);
  const lastUrlRef = useRef<string | null>(null);
  const busyRef = useRef(false);

  async function download(id: number) {
    if (busyRef.current) return;
    busyRef.current = true;
    setPending(true);
    setError(null);
    try {
      const blob = await mutation.mutateAsync({ id });
      if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
      lastUrlRef.current = saveFile(blob, `payout-request-${id}.pdf`);
    } catch (caught) {
      setError(payoutErrorKey(caught));
    } finally {
      busyRef.current = false;
      setPending(false);
    }
  }

  return { download, pending, error };
}
