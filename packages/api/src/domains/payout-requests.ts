import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  approvePayoutRequestMutation,
  cancelPayoutRequestMutation,
  createPayoutRequestMutation,
  denyPayoutRequestMutation,
  getAllPayoutRequestsOptions,
  getSinglePayoutRequestOptions,
} from '../generated/@tanstack/react-query.gen';
import { downloadPayoutRequestPdf } from '../generated/sdk.gen';
import type {
  BasePayoutRequestResponse,
  PayoutRequestErrorResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';

export type PayoutRequestState = NonNullable<BasePayoutRequestResponse['status']>;
export type PayoutRequestErrorCode = PayoutRequestErrorResponse['code'];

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
] as const;

const PAYOUT_APPROVE_AFFECTED_QUERY_IDS = [
  'getAllPayoutRequests',
  'getSinglePayoutRequest',
  'getBalanceId',
  'getBalances',
  'getAllBalance',
  'calculateTotalBalances',
  'getUsersFinancialMutations',
  'getAllTransfers',
  'getSingleTransfer',
  'getUsersTransfers',
  'getTransferSummary',
  'getTransferAggregate',
] as const;

const PAYOUT_CONFLICT_REFRESH_QUERY_IDS = [
  'getAllPayoutRequests',
  'getSinglePayoutRequest',
  'getBalanceId',
  'getBalances',
] as const;

function invalidateIds(client: QueryClient, ids: readonly string[]) {
  return Promise.all(ids.map((id) => client.invalidateQueries({ queryKey: [{ _id: id }] })));
}

function isConflictRefreshError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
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

export const createPayoutRequestOptions = (client: QueryClient) => ({
  ...createPayoutRequestMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, PAYOUT_MUTATION_QUERY_IDS),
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
      return invalidateIds(client, PAYOUT_CONFLICT_REFRESH_QUERY_IDS);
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
      return invalidateIds(client, PAYOUT_CONFLICT_REFRESH_QUERY_IDS);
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
      return invalidateIds(client, PAYOUT_CONFLICT_REFRESH_QUERY_IDS);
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
