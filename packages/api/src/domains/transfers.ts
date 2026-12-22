import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  createTransferMutation,
  deleteTransferMutation,
  getAllTransfersOptions,
  getBalanceIdQueryKey,
  getSingleTransferOptions,
  getTransferAggregateOptions,
  getTransferPdfOptions,
  getTransferSummaryOptions,
  getUsersFinancialMutationsQueryKey,
  getUsersTransfersQueryKey,
} from '../generated/@tanstack/react-query.gen';
import { createTransfer, deleteTransfer, getTransferPdf } from '../generated/sdk.gen';
import type {
  GetAllTransfersData,
  GetTransferSummaryData,
  TransferRequest,
  TransferResponse,
} from '../generated/types.gen';
import { unwrap } from '../http';

export const TRANSFERS_PAGE_SIZE = 25;

export interface TransfersListParams {
  page: number;
  pageSize?: number;
  category?: string;
  fromId?: number;
  toId?: number;
  fromDate?: string;
  tillDate?: string;
}

export interface TransferSummaryParams {
  fromId?: number;
  toId?: number;
  fromDate?: string;
  tillDate?: string;
}

type TransfersQuery = NonNullable<GetAllTransfersData['query']>;
type SummaryQuery = NonNullable<GetTransferSummaryData['query']>;

const ALL_TRANSFERS_PREFIX = [{ _id: 'getAllTransfers' }] as const;
const SINGLE_TRANSFER_PREFIX = [{ _id: 'getSingleTransfer' }] as const;
const TRANSFER_SUMMARY_PREFIX = [{ _id: 'getTransferSummary' }] as const;
const TRANSFER_AGGREGATE_PREFIX = [{ _id: 'getTransferAggregate' }] as const;
const ALL_BALANCE_PREFIX = [{ _id: 'getAllBalance' }] as const;
const AUDIT_LOG_PREFIX = [{ _id: 'getAllAuditLogEntries' }] as const;

function transfersQuery(params: TransfersListParams): TransfersQuery {
  const pageSize = params.pageSize ?? TRANSFERS_PAGE_SIZE;
  return {
    take: pageSize,
    skip: (params.page - 1) * pageSize,
    category: params.category,
    fromId: params.fromId,
    toId: params.toId,
    fromDate: params.fromDate,
    tillDate: params.tillDate,
  };
}

export function transfersListOptions(params: TransfersListParams) {
  return {
    ...getAllTransfersOptions({ query: transfersQuery(params) }),
    staleTime: 0,
    retry: false,
  };
}

export function useTransfers(params: TransfersListParams, enabled = true) {
  return useQuery({ ...transfersListOptions(params), enabled });
}

export function transferDetailOptions(id: number) {
  return {
    ...getSingleTransferOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useTransfer(id: number, enabled = true) {
  return useQuery({ ...transferDetailOptions(id), enabled });
}

function summaryQuery(params: TransferSummaryParams): SummaryQuery {
  return {
    fromId: params.fromId,
    toId: params.toId,
    fromDate: params.fromDate,
    tillDate: params.tillDate,
  };
}

export function transferSummaryOptions(params: TransferSummaryParams) {
  return {
    ...getTransferSummaryOptions({ query: summaryQuery(params) }),
    staleTime: 0,
    retry: false,
  };
}

export function useTransferSummary(params: TransferSummaryParams, enabled = true) {
  return useQuery({ ...transferSummaryOptions(params), enabled });
}

export function transferAggregateOptions(params: TransfersListParams) {
  return {
    ...getTransferAggregateOptions({ query: summaryQuery(params) }),
    staleTime: 0,
    retry: false,
  };
}

export function transferPdfOptions(id: number) {
  return {
    ...getTransferPdfOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export async function fetchTransferPdf(id: number): Promise<Blob> {
  const result = await getTransferPdf({ path: { id }, throwOnError: true });
  return (await unwrap(Promise.resolve(result))) as unknown as Blob;
}

export interface TransferInvalidation {
  id?: number;
  affectedUserIds: readonly number[];
}

function invalidateUsers(client: QueryClient, userIds: readonly number[]) {
  const unique = [...new Set(userIds)].filter((id) => Number.isInteger(id) && id > 0);
  return unique.flatMap((id) => [
    client.invalidateQueries({ queryKey: getBalanceIdQueryKey({ path: { id } }) }),
    client.invalidateQueries({ queryKey: getUsersTransfersQueryKey({ path: { id } }) }),
    client.invalidateQueries({ queryKey: getUsersFinancialMutationsQueryKey({ path: { id } }) }),
  ]);
}

export function invalidateTransferQueries(
  client: QueryClient,
  { id, affectedUserIds }: TransferInvalidation,
) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ALL_TRANSFERS_PREFIX }),
    client.invalidateQueries({
      queryKey: id !== undefined ? [{ _id: 'getSingleTransfer', path: { id } }] : SINGLE_TRANSFER_PREFIX,
    }),
    client.invalidateQueries({ queryKey: TRANSFER_SUMMARY_PREFIX }),
    client.invalidateQueries({ queryKey: TRANSFER_AGGREGATE_PREFIX }),
    client.invalidateQueries({ queryKey: ALL_BALANCE_PREFIX }),
    client.invalidateQueries({ queryKey: AUDIT_LOG_PREFIX }),
    ...invalidateUsers(client, affectedUserIds),
  ]);
}

export function createTransferOptions(
  client: QueryClient,
  affectedUserIds: readonly number[],
) {
  return {
    ...createTransferMutation(),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: (data: TransferResponse | undefined) =>
      invalidateTransferQueries(client, {
        id: (data as TransferResponse | undefined)?.id,
        affectedUserIds,
      }),
  };
}

export interface CreateTransferVariables {
  body: TransferRequest;
  affectedUserIds: readonly number[];
}

export function useCreateTransfer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variables: CreateTransferVariables) =>
      unwrap(createTransfer({ body: variables.body, throwOnError: true })),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: (data, variables) =>
      invalidateTransferQueries(client, {
        id: data.id,
        affectedUserIds: variables.affectedUserIds,
      }),
  });
}

export function deleteTransferOptions(
  client: QueryClient,
  invalidation: TransferInvalidation,
) {
  return {
    ...deleteTransferMutation(),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: () => invalidateTransferQueries(client, invalidation),
  };
}

export function useDeleteTransfer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variables: TransferInvalidation & { id: number; affectedUserIds: readonly number[] }) =>
      unwrap(deleteTransfer({ path: { id: variables.id }, throwOnError: true })),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: (_data, variables) =>
      invalidateTransferQueries(client, {
        id: variables.id,
        affectedUserIds: variables.affectedUserIds,
      }),
  });
}

export function transferRequestUserIds(request: TransferRequest): number[] {
  return [request.fromId, request.toId].filter(
    (id): id is number => id !== undefined && Number.isInteger(id) && id > 0,
  );
}

export type { TransferRequest, TransferResponse };
