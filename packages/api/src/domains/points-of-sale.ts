import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import {
  createPointOfSaleMutation,
  deletePointOfSaleMutation,
  type getAllContainersQueryKey,
  getAllPointsOfSaleOptions,
  getPointOfSaleAssociatesOptions,
  getPointOfSaleAssociatesQueryKey,
  getSinglePointOfSaleOptions,
  getSinglePointOfSaleQueryKey,
  getTransactionsOptions,
  getTransactionsQueryKey,
  unpairPointOfSaleMutation,
  updatePointOfSaleMutation,
} from '../generated/@tanstack/react-query.gen';
import type {
  ContainerResponse,
  PaginatedBaseTransactionResponse,
  TransactionResponse,
  PaginatedContainerResponse,
  PointOfSaleWithContainersResponse,
} from '../generated/types.gen';
import { transactionDetailOptions } from './activity';
import { containersListOptions } from './catalog';
import { cashierPointsOfSaleKey } from './rbac';

export const POS_LIST_PAGE_SIZE = 20;
export const POS_TRANSACTIONS_PAGE_SIZE = 20;
export const ATTACHABLE_CONTAINERS_PAGE_SIZE = 50;

export interface PointsOfSaleListParams {
  page: number;
  pageSize?: number;
  name?: string;
  ownerId?: number;
  useAuthentication?: boolean;
}

const ALL_POINTS_OF_SALE_PREFIX = [{ _id: 'getAllPointsOfSale' }] as const;

export function pointsOfSaleListOptions(params: PointsOfSaleListParams) {
  const pageSize = params.pageSize ?? POS_LIST_PAGE_SIZE;
  return {
    ...getAllPointsOfSaleOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        name: params.name || undefined,
        ownerId: params.ownerId,
        useAuthentication: params.useAuthentication,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function usePointsOfSaleList(params: PointsOfSaleListParams, enabled = true) {
  return useQuery({
    ...pointsOfSaleListOptions(params),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function pointOfSaleDetailOptions(id: number) {
  return {
    ...getSinglePointOfSaleOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function usePointOfSale(id: number, enabled = true) {
  return useQuery({ ...pointOfSaleDetailOptions(id), enabled });
}

export function useReloadPointOfSale(
  id: number,
): () => Promise<PointOfSaleWithContainersResponse | null> {
  const client = useQueryClient();
  return useCallback(async () => {
    const options = { ...pointOfSaleDetailOptions(id), networkMode: 'always' } as const;
    await client.cancelQueries({ queryKey: options.queryKey });
    try {
      return await client.fetchQuery(options);
    } catch {
      return null;
    }
  }, [client, id]);
}

export function pointOfSaleAssociatesOptions(id: number) {
  return {
    ...getPointOfSaleAssociatesOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function usePointOfSaleAssociates(id: number, enabled = true) {
  return useQuery({ ...pointOfSaleAssociatesOptions(id), enabled });
}

export function pointOfSaleTransactionsOptions(id: number, page: number) {
  return {
    ...getTransactionsOptions({
      path: { id },
      query: {
        take: POS_TRANSACTIONS_PAGE_SIZE,
        skip: (page - 1) * POS_TRANSACTIONS_PAGE_SIZE,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function pointOfSaleTransactionOptions(id: number, posId: number) {
  return {
    ...transactionDetailOptions(id, 0),
    select: (data: TransactionResponse | 'notFound') =>
      data !== 'notFound' && data.pointOfSale.id !== posId ? 'notFound' : data,
  };
}

export function usePointOfSaleTransaction(id: number, posId: number) {
  return useQuery(pointOfSaleTransactionOptions(id, posId));
}

export function usePointOfSaleTransactions(id: number, page: number, enabled = true) {
  return useQuery({
    ...pointOfSaleTransactionsOptions(id, page),
    enabled,
    placeholderData: (
      previous: PaginatedBaseTransactionResponse | undefined,
      previousQuery: { queryKey: ReturnType<typeof getTransactionsQueryKey> } | undefined,
    ) => (previousQuery?.queryKey[0].path.id === id ? previous : undefined),
  });
}

export function mergeAttachableContainers(
  owned: readonly ContainerResponse[],
  shared: readonly ContainerResponse[],
): ContainerResponse[] {
  const byId = new Map([...owned, ...shared].map((container) => [container.id, container]));
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

export function useAttachableContainers(ownerId: number | undefined, search: string, enabled = true) {
  const active = enabled && ownerId !== undefined;
  const filters = {
    page: 1,
    pageSize: ATTACHABLE_CONTAINERS_PAGE_SIZE,
    containerName: search.trim() || undefined,
  };
  const owned = useQuery({
    ...containersListOptions({ ...filters, ownerId }),
    enabled: active,
    placeholderData: (
      previous: PaginatedContainerResponse | undefined,
      previousQuery: { queryKey: ReturnType<typeof getAllContainersQueryKey> } | undefined,
    ) => (previousQuery?.queryKey[0].query?.ownerId === ownerId ? previous : undefined),
  });
  const shared = useQuery({
    ...containersListOptions({ ...filters, isPublic: true }),
    enabled: active,
    placeholderData: keepPreviousData,
  });

  return {
    containers: mergeAttachableContainers(owned.data?.records ?? [], shared.data?.records ?? []),
    isError: owned.isError || shared.isError,
    isSuccess: owned.isSuccess && shared.isSuccess,
    hasMore: [owned.data, shared.data].some(
      (page) => page !== undefined && page._pagination.count > page.records.length,
    ),
    refetch: () => Promise.all([owned.refetch(), shared.refetch()]),
  };
}

function refreshPointOfSaleLists(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ALL_POINTS_OF_SALE_PREFIX }),
    client.invalidateQueries({ queryKey: cashierPointsOfSaleKey() }),
  ]);
}

export const createPointOfSaleOptions = (client: QueryClient) => ({
  ...createPointOfSaleMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => refreshPointOfSaleLists(client),
});

export function useCreatePointOfSale() {
  return useMutation(createPointOfSaleOptions(useQueryClient()));
}

export const updatePointOfSaleOptions = (client: QueryClient, id: number) => ({
  ...updatePointOfSaleMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: (updated: PointOfSaleWithContainersResponse) => {
    client.setQueryData(getSinglePointOfSaleQueryKey({ path: { id } }), updated);
    return Promise.all([
      client.invalidateQueries({ queryKey: getSinglePointOfSaleQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: getPointOfSaleAssociatesQueryKey({ path: { id } }) }),
      refreshPointOfSaleLists(client),
    ]);
  },
});

export function useUpdatePointOfSale(id: number) {
  return useMutation(updatePointOfSaleOptions(useQueryClient(), id));
}

export const unpairPointOfSaleOptions = () => ({
  ...unpairPointOfSaleMutation(),
  retry: false,
  networkMode: 'always' as const,
});

export function useUnpairPointOfSale() {
  return useMutation(unpairPointOfSaleOptions());
}

export const deletePointOfSaleOptions = (client: QueryClient, id: number) => ({
  ...deletePointOfSaleMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      ...[
        getSinglePointOfSaleQueryKey({ path: { id } }),
        getPointOfSaleAssociatesQueryKey({ path: { id } }),
        getTransactionsQueryKey({ path: { id } }),
      ].map((queryKey) => client.invalidateQueries({ queryKey, refetchType: 'none' })),
      refreshPointOfSaleLists(client),
    ]),
});

export function useDeletePointOfSale(id: number) {
  return useMutation(deletePointOfSaleOptions(useQueryClient(), id));
}
