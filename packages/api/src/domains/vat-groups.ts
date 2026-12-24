import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { fetchAllPages } from '../fetch-all-pages';
import { createVatGroupMutation } from '../generated/@tanstack/react-query.gen';
import { getAllVatGroups, getSingleVatGroup, updateVatGroup } from '../generated/sdk.gen';
import type {
  UpdateVatGroupRequest,
  VatGroupErrorResponse,
  VatGroupResponse,
} from '../generated/types.gen';
import { productsListOptions } from './catalog';

export type VatGroupErrorCode = VatGroupErrorResponse['code'];

const ALL_VAT_GROUPS_KEY = [{ _id: 'getAllVatGroups', allPages: true }] as const;

const VAT_GROUP_AFFECTED_QUERY_IDS = [
  'getAllVatGroups',
  'getSingleVatGroup',
  'getAllProducts',
  'getAllAuditLogEntries',
] as const;

export function allVatGroupsOptions() {
  return {
    queryKey: ALL_VAT_GROUPS_KEY,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<VatGroupResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getAllVatGroups({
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

export function useVatGroups(enabled = true) {
  return useQuery({ ...allVatGroupsOptions(), enabled });
}

export function useVatGroupProductCount(vatGroupId: number, enabled = true) {
  return useQuery({
    ...productsListOptions({ page: 1, pageSize: 1, vatGroupId }),
    select: (products) => products._pagination.count,
    enabled,
  });
}

export function invalidateVatGroupQueries(client: QueryClient) {
  return Promise.all(
    VAT_GROUP_AFFECTED_QUERY_IDS.map((_id) => client.invalidateQueries({ queryKey: [{ _id }] })),
  );
}

export const createVatGroupOptions = (client: QueryClient) => ({
  ...createVatGroupMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateVatGroupQueries(client),
});

export function useCreateVatGroup() {
  return useMutation(createVatGroupOptions(useQueryClient()));
}

export interface VatGroupChange {
  id: number;
  patch: Partial<UpdateVatGroupRequest>;
}

export const updateVatGroupOptions = (client: QueryClient) => ({
  mutationFn: async ({ id, patch }: VatGroupChange): Promise<VatGroupResponse> => {
    const { data: current } = await getSingleVatGroup({ path: { id }, throwOnError: true });
    const { data } = await updateVatGroup({
      path: { id },
      body: { name: current.name, hidden: current.hidden, deleted: current.deleted, ...patch },
      throwOnError: true,
    });
    return data;
  },
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateVatGroupQueries(client),
});

export function useUpdateVatGroup() {
  return useMutation(updateVatGroupOptions(useQueryClient()));
}
