import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getWrappedQueryKey } from '../generated/@tanstack/react-query.gen';
import { getWrapped, updateWrapped } from '../generated/sdk.gen';
import type { WrappedResponse } from '../generated/types.gen';
import { ApiError, unwrap, type SdkResult } from '../http';

const WRAPPED_NOT_FOUND_CODE = 'WRAPPED_NOT_FOUND';

function isWrappedNotFound(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 404 &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'code' in error.details &&
    error.details.code === WRAPPED_NOT_FOUND_CODE
  );
}

async function wrappedOrNull(request: Promise<SdkResult<WrappedResponse>>): Promise<WrappedResponse | null> {
  try {
    return await unwrap(request);
  } catch (error) {
    if (isWrappedNotFound(error)) return null;
    throw error;
  }
}

export const myWrappedQueryKey = (id: number) => [{ _id: 'myWrapped', path: { id } }] as const;

export const wrappedPreviewQueryKey = (id: number) => getWrappedQueryKey({ path: { id } });

export function myWrappedOptions(client: QueryClient, id: number) {
  return queryOptions({
    queryKey: myWrappedQueryKey(id),
    queryFn: async ({ signal }) => {
      const wrapped = await wrappedOrNull(updateWrapped({ path: { id }, signal }));
      client.setQueryData(wrappedPreviewQueryKey(id), wrapped);
      return wrapped;
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function wrappedPreviewOptions(id: number) {
  return queryOptions<WrappedResponse | null, ApiError>({
    queryKey: wrappedPreviewQueryKey(id),
    queryFn: ({ signal }) => wrappedOrNull(getWrapped({ path: { id }, signal })),
  });
}

export function wrappedOfYearOptions(id: number, year: number) {
  return queryOptions<WrappedResponse | null, ApiError>({
    queryKey: getWrappedQueryKey({ path: { id }, query: { year } }),
    queryFn: ({ signal }) => wrappedOrNull(getWrapped({ path: { id }, query: { year }, signal })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

export function useMyWrapped(id: number, { enabled }: { enabled: boolean }) {
  return useQuery({ ...myWrappedOptions(useQueryClient(), id), enabled });
}

export function useWrappedPreview(id: number, { enabled }: { enabled: boolean }) {
  return useQuery({ ...wrappedPreviewOptions(id), enabled });
}

export function useWrappedOfYear(id: number, year: number, { enabled }: { enabled: boolean }) {
  return useQuery({ ...wrappedOfYearOptions(id, year), enabled });
}

export async function forgetWrapped(client: QueryClient, id: number): Promise<void> {
  await Promise.all([
    client.resetQueries({ queryKey: myWrappedQueryKey(id) }),
    client.resetQueries({ queryKey: wrappedPreviewQueryKey(id) }),
  ]);
}
