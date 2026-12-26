import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { getTask, getTaskStats, listTasks, retryTask } from '../generated/sdk.gen';
import type { TaskResponse } from '../generated/types.gen';
import { unwrap } from '../http';
import { useLiveRoom } from '../live/live-provider';

export type { TaskResponse, TaskStatsResponse, TaskProgress } from '../generated/types.gen';

export interface TaskFilters {
  status?: TaskResponse['status'];
  type?: string;
  page: number;
  pageSize: number;
  open?: number;
}

export function invalidateTasks(client: QueryClient) {
  return client.invalidateQueries({ queryKey: ['tasks'] }, { cancelRefetch: false });
}

export function useTasks(filters: TaskFilters) {
  const client = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useLiveRoom('tasks:all', {
    'task:updated': () => {
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        void invalidateTasks(client);
      }, 350);
    },
  });
  useEffect(() => {
    if (live.joins) void invalidateTasks(client);
    return () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, [client, live.joins]);

  const { status, type, page, pageSize, open } = filters;
  const refetchInterval = live.status === 'live' ? 30_000 : 5000;
  const list = useQuery({
    queryKey: ['tasks', 'list', { status, type, page, pageSize }],
    queryFn: ({ signal }) =>
      unwrap(
        listTasks({
          signal,
          query: { status: status && [status], type, take: pageSize, skip: (page - 1) * pageSize },
        }),
      ),
    placeholderData: keepPreviousData,
    refetchInterval,
  });
  const detail = useQuery({
    queryKey: ['tasks', 'detail', open],
    enabled: open !== undefined,
    queryFn: ({ signal }) => unwrap(getTask({ signal, path: { id: open! } })),
    refetchInterval,
  });
  const stats = useQuery({
    queryKey: ['tasks', 'stats'],
    queryFn: ({ signal }) => unwrap(getTaskStats({ signal })),
    refetchInterval,
  });
  const retry = useMutation({
    mutationFn: (id: number) => unwrap(retryTask({ path: { id } })),
    retry: false,
    onSettled: () => invalidateTasks(client),
  });
  return { list, stats, detail, retry, live: live.status === 'live', refresh: () => invalidateTasks(client) };
}
