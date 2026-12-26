import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  getServiceMessageQueryKey,
  getWrappedEnabledQueryKey,
  pingQueryKey,
} from '../generated/@tanstack/react-query.gen';
import {
  getServiceMessage,
  getWrappedEnabled,
  setMaintenanceMode,
  setServiceMessage,
  setWrappedEnabled,
} from '../generated/sdk.gen';
import type { ServiceMessageResponse, WrappedEnabledResponse } from '../generated/types.gen';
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
