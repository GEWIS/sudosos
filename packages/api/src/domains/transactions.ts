import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  deleteTransactionMutation,
  getAllAuditLogEntriesOptions,
  getAllProductsOptions,
  getAllSellerPayoutsOptions,
  getAllTransactionsOptions,
  getAllUsersOptions,
  getAllPointsOfSaleOptions,
  getBalanceIdQueryKey,
  getSinglePointOfSaleRevisionOptions,
  getSingleTransactionOptions,
  getTransactionsQueryKey,
  getTransactionInvoicesOptions,
  getUsersFinancialMutationsQueryKey,
  getUsersTransactionsQueryKey,
  updateTransactionMutation,
} from '../generated/@tanstack/react-query.gen';
import { deleteTransaction, getTransactionPdf, updateTransaction } from '../generated/sdk.gen';
import type {
  AuditLogEntryResponse,
  GetAllAuditLogEntriesData,
  GetAllTransactionsData,
  ProductResponse,
  SellerPayoutResponse,
  TransactionRequest,
  TransactionResponse,
  UserResponse,
} from '../generated/types.gen';
import { unwrap } from '../http';
import { userDetailOptions } from './users';

export const TRANSACTIONS_PAGE_SIZE = 25;
export const TRANSACTION_LOOKUP_PAGE_SIZE = 500;

export interface TransactionsListParams {
  page: number;
  pageSize?: number;
  fromId?: number;
  toId?: number;
  createdById?: number;
  pointOfSaleId?: number;
  productId?: number;
  transactionId?: number;
  fromDate?: string;
  tillDate?: string;
}

type TransactionsQuery = NonNullable<GetAllTransactionsData['query']>;

const ALL_TRANSACTIONS_PREFIX = [{ _id: 'getAllTransactions' }] as const;
const SINGLE_TRANSACTION_PREFIX = [{ _id: 'getSingleTransaction' }] as const;
const ALL_BALANCE_PREFIX = [{ _id: 'getAllBalance' }] as const;
const AUDIT_LOG_PREFIX = [{ _id: 'getAllAuditLogEntries' }] as const;

function transactionsQuery(params: TransactionsListParams): TransactionsQuery {
  const pageSize = params.pageSize ?? TRANSACTIONS_PAGE_SIZE;
  return {
    take: pageSize,
    skip: (params.page - 1) * pageSize,
    fromId: params.fromId,
    toId: params.toId,
    createdById: params.createdById,
    pointOfSaleId: params.pointOfSaleId,
    productId: params.productId,
    transactionId: params.transactionId,
    fromDate: params.fromDate,
    tillDate: params.tillDate,
  };
}

export function transactionsListOptions(params: TransactionsListParams) {
  return {
    ...getAllTransactionsOptions({ query: transactionsQuery(params) }),
    staleTime: 0,
    retry: false,
  };
}

export function useTransactions(params: TransactionsListParams, enabled = true) {
  return useQuery({ ...transactionsListOptions(params), enabled });
}

export function transactionDetailOptions(id: number) {
  return {
    ...getSingleTransactionOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useTransaction(id: number, enabled = true) {
  return useQuery({ ...transactionDetailOptions(id), enabled });
}

export function transactionInvoicesOptions(id: number) {
  return {
    ...getTransactionInvoicesOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useTransactionInvoices(id: number, enabled = true) {
  return useQuery({ ...transactionInvoicesOptions(id), enabled });
}

export function pointOfSaleRevisionOptions(id: number, revision: number) {
  return {
    ...getSinglePointOfSaleRevisionOptions({ path: { id, revision } }),
    staleTime: 0,
    retry: false,
  };
}

export function usePointOfSaleRevision(id: number, revision: number, enabled = true) {
  return useQuery({ ...pointOfSaleRevisionOptions(id, revision), enabled });
}

export function accountLookupOptions(search = '') {
  return {
    ...getAllUsersOptions({
      query: {
        take: TRANSACTION_LOOKUP_PAGE_SIZE,
        skip: 0,
        search: search.trim() || undefined,
        deleted: false,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useAccountLookup(search = '', enabled = true) {
  return useQuery({ ...accountLookupOptions(search), enabled });
}

export function pointOfSaleLookupOptions() {
  return {
    ...getAllPointsOfSaleOptions({ query: { take: TRANSACTION_LOOKUP_PAGE_SIZE, skip: 0 } }),
    staleTime: 0,
    retry: false,
  };
}

export function usePointOfSaleLookup(enabled = true) {
  return useQuery({ ...pointOfSaleLookupOptions(), enabled });
}

export function productLookupOptions(search = '') {
  return {
    ...getAllProductsOptions({
      query: {
        take: TRANSACTION_LOOKUP_PAGE_SIZE,
        skip: 0,
        productName: search.trim() || undefined,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useProductLookup(search = '', enabled = true) {
  return useQuery({ ...productLookupOptions(search), enabled });
}

export function productRevisionOptions(id: number, revision: number) {
  return {
    ...getAllProductsOptions({ query: { productId: id, productRevision: revision, take: 1, skip: 0 } }),
    staleTime: 0,
    retry: false,
  };
}

export function useProductRevisions(
  products: readonly { id: number; revision: number }[],
  enabled = true,
): { records: ProductResponse[]; isLoading: boolean } {
  const queries = useQueries({
    queries: products.map(({ id, revision }) => ({ ...productRevisionOptions(id, revision), enabled })),
  });
  return {
    records: queries.flatMap((query) => query.data?.records ?? []),
    isLoading: queries.some((query) => query.isLoading),
  };
}

export function useUsersById(
  ids: readonly number[],
  enabled = true,
): { records: UserResponse[]; isLoading: boolean } {
  const queries = useQueries({
    queries: ids.map((id) => ({ ...userDetailOptions(id), enabled })),
  });
  return {
    records: queries.flatMap((query) => (query.data ? [query.data] : [])),
    isLoading: queries.some((query) => query.isLoading),
  };
}

export function sellerPayoutsForSellerOptions(
  sellerId: number,
  fromDate?: string,
  tillDate?: string,
) {
  return {
    ...getAllSellerPayoutsOptions({
      query: { requestedById: sellerId, fromDate, tillDate, take: 20, skip: 0 },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useSellerPayoutsForSeller(
  sellerId: number,
  fromDate?: string,
  tillDate?: string,
  enabled = true,
) {
  return useQuery({ ...sellerPayoutsForSellerOptions(sellerId, fromDate, tillDate), enabled });
}

export interface SellerPayoutWarning {
  sellerId: number;
  payouts: readonly SellerPayoutResponse[];
}

export function useSellerPayoutWarnings(
  sellerIds: readonly number[],
  purchaseTime: string | undefined,
  enabled = true,
) {
  const queries = useQueries({
    queries: sellerIds.map((sellerId) => ({
      ...sellerPayoutsForSellerOptions(sellerId, purchaseTime, purchaseTime),
      enabled: enabled && purchaseTime !== undefined,
    })),
  });
  return sellerIds.flatMap((sellerId, index): SellerPayoutWarning[] => {
    const activePayouts = (queries[index]?.data?.records ?? []).filter((payout) => !payout.reversedAt);
    return activePayouts.length > 0 ? [{ sellerId, payouts: activePayouts }] : [];
  });
}

type AuditEntityType = NonNullable<NonNullable<GetAllAuditLogEntriesData['query']>['entityType']>[number];

export function auditLogEntriesOptions(entityType: AuditEntityType, entityId: number) {
  return {
    ...getAllAuditLogEntriesOptions({
      query: { entityType: [entityType], entityId: String(entityId), take: 50, skip: 0 },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useAuditLogEntries(
  entityType: AuditEntityType,
  entityId: number,
  enabled = true,
) {
  return useQuery({ ...auditLogEntriesOptions(entityType, entityId), enabled });
}

export async function fetchTransactionPdf(id: number): Promise<Blob> {
  const result = await getTransactionPdf({ path: { id }, throwOnError: true });
  return (await unwrap(Promise.resolve(result))) as unknown as Blob;
}

export interface TransactionInvalidation {
  id?: number;
  affectedUserIds: readonly number[];
  pointOfSaleId?: number;
}

function invalidateUsers(client: QueryClient, userIds: readonly number[]) {
  const unique = [...new Set(userIds)].filter((id) => Number.isInteger(id) && id > 0);
  return unique.flatMap((id) => [
    client.invalidateQueries({ queryKey: getBalanceIdQueryKey({ path: { id } }) }),
    client.invalidateQueries({ queryKey: getUsersTransactionsQueryKey({ path: { id } }) }),
    client.invalidateQueries({ queryKey: getUsersFinancialMutationsQueryKey({ path: { id } }) }),
  ]);
}

export function invalidateTransactionQueries(
  client: QueryClient,
  { id, affectedUserIds, pointOfSaleId }: TransactionInvalidation,
) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ALL_TRANSACTIONS_PREFIX }),
    client.invalidateQueries({
      queryKey: id !== undefined ? [{ _id: 'getSingleTransaction', path: { id } }] : SINGLE_TRANSACTION_PREFIX,
    }),
    client.invalidateQueries({
      queryKey: pointOfSaleId !== undefined
        ? getTransactionsQueryKey({ path: { id: pointOfSaleId } })
        : [{ _id: 'getTransactions' }],
    }),
    client.invalidateQueries({ queryKey: ALL_BALANCE_PREFIX }),
    client.invalidateQueries({ queryKey: AUDIT_LOG_PREFIX }),
    ...invalidateUsers(client, affectedUserIds),
  ]);
}

export function updateTransactionOptions(
  client: QueryClient,
  invalidation: TransactionInvalidation,
) {
  return {
    ...updateTransactionMutation(),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: () => invalidateTransactionQueries(client, invalidation),
  };
}

export interface UpdateTransactionVariables {
  id: number;
  body: TransactionRequest;
  affectedUserIds: readonly number[];
  pointOfSaleId?: number;
}

export function useUpdateTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variables: UpdateTransactionVariables) =>
      unwrap(
        updateTransaction({
          path: { id: variables.id },
          body: variables.body,
          throwOnError: true,
        }),
      ),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: (_data, variables) =>
      invalidateTransactionQueries(client, {
        id: variables.id,
        affectedUserIds: variables.affectedUserIds,
        pointOfSaleId: variables.pointOfSaleId,
      }),
  });
}

export function deleteTransactionOptions(
  client: QueryClient,
  invalidation: TransactionInvalidation,
) {
  return {
    ...deleteTransactionMutation(),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: () => invalidateTransactionQueries(client, invalidation),
  };
}

export interface DeleteTransactionVariables extends TransactionInvalidation {
  id: number;
  affectedUserIds: readonly number[];
}

export function useDeleteTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variables: DeleteTransactionVariables) =>
      unwrap(
        deleteTransaction({
          path: { id: variables.id },
          throwOnError: true,
        }),
      ),
    retry: false,
    networkMode: 'always' as const,
    onSuccess: (_data, variables) =>
      invalidateTransactionQueries(client, {
        id: variables.id,
        affectedUserIds: variables.affectedUserIds,
        pointOfSaleId: variables.pointOfSaleId,
      }),
  });
}

export type { AuditLogEntryResponse, ProductResponse, SellerPayoutResponse, TransactionResponse, UserResponse };
