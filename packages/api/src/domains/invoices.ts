import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { fetchAllPages } from '../fetch-all-pages';
import {
  createInvoiceMutation,
  deleteInvoiceMutation,
  deleteInvoiceUserMutation,
  getAllBalanceQueryKey,
  getAllInvoicesOptions,
  getAllInvoicesQueryKey,
  getSingleInvoiceOptions,
  getSingleInvoiceQueryKey,
  getSingleInvoiceUserQueryKey,
  putInvoiceUserMutation,
  updateInvoiceMutation,
} from '../generated/@tanstack/react-query.gen';
import {
  downloadInvoicePdf,
  getAllBalance,
  getAllInvoices,
  getAllTransactions,
  getEligibleTransactions,
  getInvoiceDrift,
  getSingleInvoiceUser,
  previewInvoice,
} from '../generated/sdk.gen';
import type {
  BalanceResponse,
  BaseTransactionResponse,
  CreateInvoiceRequest,
  GetAllBalanceData,
  InvoiceDriftResponse,
  InvoiceResponseTypes,
  InvoiceStatusResponse,
  InvoiceUserResponse,
  TransactionResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';

export type InvoiceState = InvoiceStatusResponse['state'];

export const INVOICES_PAGE_SIZE = 20;

export interface InvoicesListParams {
  page: number;
  pageSize?: number;
  search?: string;
  status?: InvoiceState;
  toId?: number;
  fromDate?: string;
  tillDate?: string;
}

export interface EligibleInvoiceTransactionsParams {
  forId: number;
  fromDate: string;
  tillDate?: string;
}

export interface DownloadInvoicePdfVariables {
  id: number;
  force?: boolean;
}

export interface LatestInvoiceParams {
  toId?: number;
  excludeDeleted?: boolean;
}

const INVOICE_ACCOUNTS_TO_INVOICE_QUERY = {
  userTypes: ['INVOICE'],
  maxBalance: -1,
  orderBy: 'amount',
  orderDirection: 'ASC',
  includeDeleted: false,
} satisfies GetAllBalanceData['query'];

const INVOICE_AFFECTED_QUERY_IDS = [
  'getAllInvoices',
  'getSingleInvoice',
  'getInvoiceDrift',
  'getEligibleTransactions',
  'getAllTransactions',
  'getSingleTransaction',
  'getTransactionInvoices',
  'getBalances',
  'getBalanceId',
  'getAllBalance',
  'calculateTotalBalances',
  'getUsersFinancialMutations',
  'getAllTransfers',
  'getSingleTransfer',
  'getUsersTransfers',
  'getTransferSummary',
  'getTransferAggregate',
  'calculateFines',
  'getAllUsers',
] as const;

export function invoicesListOptions(params: InvoicesListParams) {
  const pageSize = params.pageSize ?? INVOICES_PAGE_SIZE;
  return {
    ...getAllInvoicesOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        search: params.search || undefined,
        status: params.status,
        toId: params.toId,
        fromDate: params.fromDate,
        tillDate: params.tillDate,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useInvoicesList(params: InvoicesListParams, enabled = true) {
  return useQuery({ ...invoicesListOptions(params), enabled });
}

export function invoiceDetailOptions(id: number) {
  return {
    ...getSingleInvoiceOptions({ path: { id }, query: { returnEntries: true } }),
    staleTime: 0,
    retry: false,
  };
}

export function useInvoice(id: number, enabled = true) {
  return useQuery({ ...invoiceDetailOptions(id), enabled });
}

export function eligibleInvoiceTransactionsOptions(params: EligibleInvoiceTransactionsParams) {
  return {
    queryKey: [{ _id: 'getEligibleTransactions', allPages: true, query: params }] as const,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<TransactionResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getEligibleTransactions({
          query: { ...params, take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useEligibleInvoiceTransactions(
  params: EligibleInvoiceTransactionsParams,
  enabled = true,
) {
  return useQuery({ ...eligibleInvoiceTransactionsOptions(params), enabled });
}

export function invoiceDriftOptions() {
  return {
    queryKey: [{ _id: 'getInvoiceDrift', allPages: true }] as const,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<InvoiceDriftResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getInvoiceDrift({
          query: { take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useInvoiceDrift(enabled = true) {
  return useQuery({ ...invoiceDriftOptions(), enabled });
}

export function invoiceTransactionsOptions(invoiceId: number) {
  return {
    queryKey: [{ _id: 'getAllTransactions', allPages: true, query: { invoiceId } }] as const,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<BaseTransactionResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getAllTransactions({
          query: { invoiceId, take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useInvoiceTransactions(invoiceId: number, enabled = true) {
  return useQuery({ ...invoiceTransactionsOptions(invoiceId), enabled });
}

export function invoiceUserDefaultsOptions(userId: number) {
  return {
    queryKey: getSingleInvoiceUserQueryKey({ path: { id: userId } }),
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<InvoiceUserResponse | null> => {
      try {
        const { data } = await getSingleInvoiceUser({
          path: { id: userId },
          signal,
          throwOnError: true,
        });
        return data;
      } catch (error) {
        if (isMissingInvoiceUser(error)) return null;
        throw error;
      }
    },
    staleTime: 0,
    retry: false,
  };
}

function isMissingInvoiceUser(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 404 &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'code' in error.details &&
    error.details.code === 'INVOICE_USER_NOT_FOUND'
  );
}

export function useInvoiceUserDefaults(userId: number, enabled = true) {
  return useQuery({ ...invoiceUserDefaultsOptions(userId), enabled });
}

export function invoiceAccountsToInvoiceOptions() {
  return {
    queryKey: getAllBalanceQueryKey({ query: INVOICE_ACCOUNTS_TO_INVOICE_QUERY }),
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<BalanceResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getAllBalance({
          query: { ...INVOICE_ACCOUNTS_TO_INVOICE_QUERY, take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useInvoiceAccountsToInvoice(enabled = true) {
  return useQuery({ ...invoiceAccountsToInvoiceOptions(), enabled });
}

export function latestInvoiceOptions(params?: LatestInvoiceParams) {
  const excludeDeleted = params?.excludeDeleted ?? false;
  const query = {
    take: excludeDeleted ? 10 : 1,
    skip: 0,
    ...(params?.toId !== undefined ? { toId: params.toId } : {}),
  };
  return {
    queryKey: getAllInvoicesQueryKey({ query }),
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<InvoiceResponseTypes | null> => {
      const { data } = await getAllInvoices({ query, signal, throwOnError: true });
      if (excludeDeleted) {
        return data.records.find((invoice) => invoice.currentState.state !== 'DELETED') ?? null;
      }
      return data.records[0] ?? null;
    },
    staleTime: 0,
    retry: false,
  };
}

export function useLatestInvoice(params?: LatestInvoiceParams, enabled = true) {
  return useQuery({ ...latestInvoiceOptions(params), enabled });
}

function invalidateInvoiceEffects(client: QueryClient) {
  return Promise.all(
    INVOICE_AFFECTED_QUERY_IDS.map((id) => client.invalidateQueries({ queryKey: [{ _id: id }] })),
  );
}

export const createInvoiceOptions = (client: QueryClient) => ({
  ...createInvoiceMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateInvoiceEffects(client),
});

export function useCreateInvoice() {
  return useMutation(createInvoiceOptions(useQueryClient()));
}

export const updateInvoiceOptions = (client: QueryClient, id: number) => ({
  ...updateInvoiceMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateInvoiceEffects(client),
});

export function useUpdateInvoice(id: number) {
  return useMutation(updateInvoiceOptions(useQueryClient(), id));
}

export const deleteInvoiceOptions = (client: QueryClient, id: number) => ({
  ...deleteInvoiceMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateInvoiceEffects(client),
});

export function useDeleteInvoice(id: number) {
  return useMutation(deleteInvoiceOptions(useQueryClient(), id));
}

function invalidateInvoiceUserDefaults(client: QueryClient, userId: number) {
  return client.invalidateQueries({
    queryKey: getSingleInvoiceUserQueryKey({ path: { id: userId } }),
  });
}

export const upsertInvoiceUserDefaultsOptions = (client: QueryClient, userId: number) => ({
  ...putInvoiceUserMutation({ path: { id: userId } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateInvoiceUserDefaults(client, userId),
});

export function useUpsertInvoiceUserDefaults(userId: number) {
  return useMutation(upsertInvoiceUserDefaultsOptions(useQueryClient(), userId));
}

export const deleteInvoiceUserDefaultsOptions = (client: QueryClient, userId: number) => ({
  ...deleteInvoiceUserMutation({ path: { id: userId } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateInvoiceUserDefaults(client, userId),
});

export function useDeleteInvoiceUserDefaults(userId: number) {
  return useMutation(deleteInvoiceUserDefaultsOptions(useQueryClient(), userId));
}

export const previewInvoicePdfOptions = () => ({
  mutationFn: async (body: CreateInvoiceRequest): Promise<Blob> => {
    const { data } = await previewInvoice({ body, parseAs: 'blob', throwOnError: true });
    return data;
  },
  retry: false,
  networkMode: 'always' as const,
});

export function usePreviewInvoicePdf() {
  return useMutation(previewInvoicePdfOptions());
}

export const downloadInvoicePdfOptions = (client: QueryClient) => ({
  mutationFn: async ({ id, force }: DownloadInvoicePdfVariables): Promise<Blob> => {
    const { data } = await downloadInvoicePdf({
      path: { id },
      query: force ? { force } : undefined,
      parseAs: 'blob',
      throwOnError: true,
    });
    return data;
  },
  retry: false,
  networkMode: 'always' as const,
  onSuccess: (_blob: Blob, { id, force }: DownloadInvoicePdfVariables) =>
    force
      ? client.invalidateQueries({ queryKey: getSingleInvoiceQueryKey({ path: { id } }) })
      : undefined,
});

export function useDownloadInvoicePdf() {
  return useMutation(downloadInvoicePdfOptions(useQueryClient()));
}
