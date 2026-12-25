import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  cancelPaymentRequestMutation,
  createPaymentRequestMutation,
  getAllPaymentRequestsOptions,
  getSinglePaymentRequestOptions,
  markPaymentRequestFulfilledExternallyMutation,
} from '../generated/@tanstack/react-query.gen';
import type {
  BasePaymentRequestResponse,
  GetAllPaymentRequestsData,
  PaginatedBasePaymentRequestResponse,
  PaymentRequestErrorResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';

export type PaymentRequestStatus = NonNullable<
  NonNullable<GetAllPaymentRequestsData['query']>['status']
>[number];
export type PaymentRequestErrorCode = PaymentRequestErrorResponse['code'];

export type PaymentRequestsListParams = NonNullable<GetAllPaymentRequestsData['query']>;

export type PaymentRequestFailure =
  | { kind: 'code'; code: PaymentRequestErrorCode; message: string }
  | { kind: 'validation'; errors: string[] }
  | { kind: 'not-enabled' | 'forbidden' | 'maintenance' | 'server' | 'unknown' };

export const PAYMENT_REQUESTS_PAGE_SIZE = 20;

const ERROR_CODES: Record<PaymentRequestErrorCode, true> = {
  INVALID_FILTER: true,
  BENEFICIARY_NOT_FOUND: true,
  INVALID_EXPIRES_AT: true,
  INVALID_AMOUNT: true,
  DESCRIPTION_TOO_LONG: true,
  INVALID_BENEFICIARY: true,
  PAYMENT_REQUEST_NOT_FOUND: true,
  INVALID_STATE_TRANSITION: true,
  REASON_REQUIRED: true,
  REASON_TOO_LONG: true,
  USER_DELETED: true,
  USER_INACTIVE: true,
  PAYMENT_IN_PROGRESS: true,
};

const REQUEST_QUERY_IDS = ['getAllPaymentRequests', 'getAllAuditLogEntries'] as const;

const PAID_QUERY_IDS = [
  'getBalances',
  'getBalanceId',
  'getAllBalance',
  'calculateTotalBalances',
  'getUsersFinancialMutations',
  'getUsersPaymentRequests',
  'getAllTransfers',
  'getSingleTransfer',
  'getUsersTransfers',
  'getTransferSummary',
  'getTransferAggregate',
  'calculateFines',
  'returnAllFineHandoutEvents',
  'returnSingleFineHandoutEvent',
  'getFineReport',
] as const;

const SERVER_STILL_PENDING_RETRY_MS = 30_000;
const MAX_TIMER_MS = 2_147_000_000;

export function untilExpiry(
  requests: readonly Pick<BasePaymentRequestResponse, 'status' | 'expiresAt'>[],
): number | false {
  const expiries = requests
    .filter((request) => request.status === 'PENDING')
    .map((request) => Date.parse(request.expiresAt));
  if (expiries.length === 0) return false;
  const remaining = Math.min(...expiries) - Date.now();
  if (remaining <= 0) return SERVER_STILL_PENDING_RETRY_MS;
  return Math.min(remaining + 1000, MAX_TIMER_MS);
}

function isErrorCode(code: unknown): code is PaymentRequestErrorCode {
  return typeof code === 'string' && Object.hasOwn(ERROR_CODES, code);
}

export function paymentRequestFailure(error: unknown): PaymentRequestFailure {
  if (!(error instanceof ApiError)) return { kind: 'unknown' };
  const { status, details, message } = error;
  if (status === 403) return { kind: 'forbidden' };
  if (status === 503) return { kind: 'maintenance' };
  if (status >= 500) return { kind: 'server' };
  if (typeof details !== 'object' || details === null) {
    return { kind: status === 404 ? 'not-enabled' : 'unknown' };
  }
  if ('code' in details && isErrorCode(details.code)) {
    return { kind: 'code', code: details.code, message };
  }
  if ('errors' in details && Array.isArray(details.errors)) {
    return {
      kind: 'validation',
      errors: details.errors.filter((item): item is string => typeof item === 'string'),
    };
  }
  return { kind: 'unknown' };
}

export function isPaymentRequestOutcomeUnknown(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status < 400 || error.status >= 500;
}

function invalidateIds(client: QueryClient, ids: readonly string[]) {
  return Promise.all(ids.map((id) => client.invalidateQueries({ queryKey: [{ _id: id }] })));
}

function invalidateDetail(client: QueryClient, uuid: string) {
  return client.invalidateQueries({
    queryKey: [{ _id: 'getSinglePaymentRequest', path: { id: uuid } }],
  });
}

function invalidateRequest(client: QueryClient, uuid: string) {
  return Promise.all([invalidateIds(client, REQUEST_QUERY_IDS), invalidateDetail(client, uuid)]);
}

function refreshAfterFailure(
  client: QueryClient,
  uuid: string,
  error: unknown,
  settlementIds: readonly string[] = [],
) {
  if (isPaymentRequestOutcomeUnknown(error)) {
    return Promise.all([invalidateRequest(client, uuid), invalidateIds(client, settlementIds)]);
  }
  const failure = paymentRequestFailure(error);
  if (failure.kind !== 'code') return undefined;
  if (failure.code === 'PAYMENT_IN_PROGRESS') return invalidateDetail(client, uuid);
  const settled = failure.code === 'INVALID_STATE_TRANSITION';
  if (!settled && failure.code !== 'PAYMENT_REQUEST_NOT_FOUND') return undefined;
  return Promise.all([
    invalidateIds(client, ['getAllPaymentRequests']),
    invalidateDetail(client, uuid),
    invalidateIds(client, settled ? settlementIds : []),
  ]);
}

export function paymentRequestsListOptions(params: PaymentRequestsListParams = {}) {
  return {
    ...getAllPaymentRequestsOptions({
      query: {
        ...params,
        take: params.take ?? PAYMENT_REQUESTS_PAGE_SIZE,
        skip: params.skip ?? 0,
      },
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query: { state: { data?: PaginatedBasePaymentRequestResponse } }) =>
      untilExpiry(query.state.data?.records ?? []),
    retry: false,
  };
}

export function usePaymentRequests(params: PaymentRequestsListParams = {}, enabled = true) {
  return useQuery({ ...paymentRequestsListOptions(params), enabled });
}

export function paymentRequestDetailOptions(uuid: string) {
  return {
    ...getSinglePaymentRequestOptions({ path: { id: uuid } }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query: { state: { data?: BasePaymentRequestResponse } }) =>
      untilExpiry(query.state.data ? [query.state.data] : []),
    retry: false,
  };
}

export function usePaymentRequest(uuid: string, enabled = true) {
  return useQuery({ ...paymentRequestDetailOptions(uuid), enabled });
}

export const createPaymentRequestOptions = (client: QueryClient) => ({
  ...createPaymentRequestMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: (data: { uuid: string }) => {
    void invalidateRequest(client, data.uuid);
  },
  onError: (error: unknown) => {
    if (isPaymentRequestOutcomeUnknown(error)) void invalidateIds(client, REQUEST_QUERY_IDS);
  },
});

export function useCreatePaymentRequest() {
  return useMutation(createPaymentRequestOptions(useQueryClient()));
}

export const cancelPaymentRequestOptions = (client: QueryClient, uuid: string) => ({
  ...cancelPaymentRequestMutation({ path: { id: uuid } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateRequest(client, uuid),
  onError: (error: unknown) => refreshAfterFailure(client, uuid, error),
});

export function useCancelPaymentRequest(uuid: string) {
  return useMutation(cancelPaymentRequestOptions(useQueryClient(), uuid));
}

export const markPaymentRequestPaidOptions = (client: QueryClient, uuid: string) => ({
  ...markPaymentRequestFulfilledExternallyMutation({ path: { id: uuid } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => Promise.all([invalidateRequest(client, uuid), invalidateIds(client, PAID_QUERY_IDS)]),
  onError: (error: unknown) => refreshAfterFailure(client, uuid, error, PAID_QUERY_IDS),
});

export function useMarkPaymentRequestPaid(uuid: string) {
  return useMutation(markPaymentRequestPaidOptions(useQueryClient(), uuid));
}
