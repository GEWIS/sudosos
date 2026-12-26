import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getUserSyncResults, startUserSyncPreview } from '../generated/sdk.gen';
import type { UserSyncResponse, UserSyncResultUser } from '../generated/types.gen';
import { zTaskResponse, zUserSyncResponse } from '../generated/zod.gen';
import { ApiError, unwrap } from '../http';
import { invalidateTasks } from './tasks';

export type UserSyncSource = 'LDAP' | 'GEWISDB';
export type UserSyncPreviewSource = UserSyncSource | 'ALL';
export type UserSyncPreviewResponse = UserSyncResponse;
export type { UserSyncResultUser };

interface PreviewPage {
  task?: number;
  outcome: UserSyncResultUser['outcome'];
  page: number;
  pageSize: number;
}

export async function beginPreview(source: UserSyncPreviewSource) {
  const task = await unwrap(
    startUserSyncPreview({
      query: source === 'ALL' ? undefined : { service: [source === 'LDAP' ? 'ldap' : 'gewisdb'] },
    }),
  );
  const parsed = zTaskResponse.safeParse(task);
  if (!parsed.success) throw new ApiError(0, 'Invalid preview task.');
  return parsed.data;
}

export async function readPreview({ task, outcome, page, pageSize }: PreviewPage, signal?: AbortSignal) {
  if (!task) throw new ApiError(0, 'Missing preview task.');
  const result = await unwrap(
    getUserSyncResults({
      signal,
      path: { id: task },
      query: { outcome, take: pageSize, skip: (page - 1) * pageSize },
    }),
  );
  const parsed = zUserSyncResponse.safeParse(result);
  if (!parsed.success || parsed.data.task.id !== task) throw new ApiError(0, 'Invalid preview response.');
  return parsed.data;
}

export function useUserSyncPreview(search: PreviewPage, onStart: (id: number) => void) {
  const client = useQueryClient();
  const [previous, setPrevious] = useState<UserSyncResponse | null>(null);
  const start = useMutation({
    mutationFn: beginPreview,
    retry: false,
    onSuccess: ({ id }) => onStart(id),
    onSettled: () => invalidateTasks(client),
  });
  const query = useQuery({
    queryKey: ['user-sync', search],
    enabled: Boolean(search.task),
    queryFn: ({ signal }) => readPreview(search, signal),
    placeholderData: (last) =>
      last?.task.id === search.task && last?.task.status === 'completed'
        ? { ...last, records: [] }
        : undefined,
    refetchInterval: ({ state }) => {
      const status = state.data?.task.status;
      return !state.error && (status === 'pending' || status === 'processing') ? 2500 : false;
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const task = query.data?.task;
  const data = task?.status === 'completed' ? query.data : previous;
  const readError = !start.error && query.error;
  const expired = readError instanceof ApiError && readError.status === 404;
  const pending =
    start.isPending ||
    Boolean(
      search.task && !query.error && (!task || task.status === 'pending' || task.status === 'processing'),
    );
  return {
    run: (source: UserSyncPreviewSource) => {
      setPrevious(data ?? null);
      start.mutate(source);
    },
    resume: readError && !expired ? () => void query.refetch() : undefined,
    loadingPage: query.isPlaceholderData,
    data: expired ? null : (data ?? null),
    error: start.error || query.error,
    failed: !start.error && task?.status === 'failed',
    progress: pending ? task?.progress : undefined,
    pending,
  };
}
