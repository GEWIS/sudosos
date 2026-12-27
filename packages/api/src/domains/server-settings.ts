import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  getOpeningCategoriesQueryKey,
  getServiceMessageQueryKey,
  getWrappedEnabledQueryKey,
  pingQueryKey,
} from '../generated/@tanstack/react-query.gen';
import {
  getOpeningCategories,
  getServiceMessage,
  getWrappedEnabled,
  setMaintenanceMode,
  setOpeningCategories,
  setServiceMessage,
  setWrappedEnabled,
} from '../generated/sdk.gen';
import type {
  OpeningCategoriesResponse,
  ServiceMessageResponse,
  WrappedEnabledResponse,
} from '../generated/types.gen';
import { ApiError, unwrap } from '../http';

export function wrappedEnabledOptions() {
  return queryOptions<WrappedEnabledResponse, ApiError>({
    queryKey: getWrappedEnabledQueryKey(),
    queryFn: ({ signal }) => unwrap(getWrappedEnabled({ signal })),
  });
}

export function useWrappedEnabled({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...wrappedEnabledOptions(), enabled });
}

export function useServiceMessage() {
  return useQuery<ServiceMessageResponse, ApiError>({
    queryKey: getServiceMessageQueryKey(),
    queryFn: ({ signal }) => unwrap(getServiceMessage({ signal })),
  });
}

export function openingCategoriesOptions() {
  return queryOptions<OpeningCategoriesResponse, ApiError>({
    queryKey: getOpeningCategoriesQueryKey(),
    queryFn: ({ signal }) => unwrap(getOpeningCategories({ signal })),
  });
}

export function useOpeningCategories() {
  return useQuery(openingCategoriesOptions());
}

export async function saveOpeningCategories(categories: OpeningCategoriesResponse): Promise<void> {
  await unwrap(setOpeningCategories({ body: categories }));
}

export function useSetOpeningCategories() {
  const client = useQueryClient();
  return useMutation<void, ApiError, OpeningCategoriesResponse>({
    mutationFn: saveOpeningCategories,
    onSettled: () => client.invalidateQueries({ queryKey: getOpeningCategoriesQueryKey() }),
  });
}

export async function invalidateMaintenanceQuery(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: pingQueryKey() });
}

export async function invalidateWrappedEnabledQuery(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: getWrappedEnabledQueryKey() });
}

export async function setMaintenanceModeEnabled(enabled: boolean): Promise<void> {
  await unwrap(setMaintenanceMode({ body: { enabled } }));
}

export async function setWrappedEnabledValue(enabled: boolean): Promise<void> {
  await unwrap(setWrappedEnabled({ body: { enabled } }));
}

export function useSetMaintenanceMode() {
  const client = useQueryClient();
  return useMutation<void, ApiError, boolean>({
    mutationFn: setMaintenanceModeEnabled,
    onSettled: () => invalidateMaintenanceQuery(client),
  });
}

export function useSetServiceMessage() {
  const client = useQueryClient();
  return useMutation<void, ApiError, string>({
    mutationFn: async (message) => {
      await unwrap(setServiceMessage({ body: { message } }));
    },
    onSettled: () => client.invalidateQueries({ queryKey: getServiceMessageQueryKey() }),
  });
}

export function useSetWrappedEnabled() {
  const client = useQueryClient();
  return useMutation<void, ApiError, boolean>({
    mutationFn: setWrappedEnabledValue,
    onSettled: () => invalidateWrappedEnabledQuery(client),
  });
}
