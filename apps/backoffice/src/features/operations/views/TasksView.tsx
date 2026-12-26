import { ApiError, canOpenTasks, canPreviewUserSync, LiveProvider, useSession, useTasks } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { Alert } from '@sudosos/ui';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { TasksContent } from '../components/TasksContent';
import { parseTaskSearch } from '../hooks/tasks.pure';

function Queue() {
  const { can } = useSession();
  const search = parseTaskSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  const { list, stats, detail, retry, refresh } = useTasks(search);
  const { t } = useTranslation(undefined, { keyPrefix: 'operations.tasks' });
  if (list.error instanceof ApiError && list.error.status === 503) return <MaintenanceNotice />;
  if (list.error instanceof ApiError && list.error.status === 403)
    return <Alert variant="destructive">{t('denied')}</Alert>;
  const total = list.data?._pagination.count ?? 0;
  const last = Math.max(1, Math.ceil(total / search.pageSize));
  if (list.data && !list.isPlaceholderData && search.page > last) {
    return <Navigate replace to="/operations/tasks" search={{ ...search, page: last }} />;
  }
  return (
    <TasksContent
      search={search}
      onChange={(patch) => {
        retry.reset();
        void navigate({ to: '/operations/tasks', search: { ...search, ...patch }, resetScroll: false });
      }}
      detail={detail.data}
      rows={list.data?.records ?? []}
      total={total}
      counts={stats.data}
      state={list.data ? 'loaded' : list.error ? 'error' : 'loading'}
      stale={Boolean(list.data && (list.error || stats.error || detail.error))}
      refreshing={list.isPlaceholderData}
      onRefresh={() => void refresh()}
      retryFailed={retry.isError}
      retrying={retry.isPending}
      onRetry={can('retry', 'all', 'Task', '*') ? (id) => retry.mutate(id) : undefined}
      canPreview={canPreviewUserSync(can)}
    />
  );
}

export function TasksView() {
  const { can, token } = useSession();
  const { t } = useTranslation();
  if (!canOpenTasks(can)) return <Alert variant="destructive">{t('operations.tasks.denied')}</Alert>;
  return (
    <LiveProvider token={token}>
      <Queue />
    </LiveProvider>
  );
}
