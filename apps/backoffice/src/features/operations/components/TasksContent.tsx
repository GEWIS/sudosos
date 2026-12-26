import type { TaskResponse, TaskStatsResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { formatDateTime } from '../../../lib/format.pure';
import { ROW_LINK_CLASS, TableCard, type TableCardState } from '../../../lib/TableCard';
import { TASK_STATES, TASK_TYPES, type parseTaskSearch } from '../hooks/tasks.pure';

type Search = ReturnType<typeof parseTaskSearch>;
const tones = {
  pending: 'neutral',
  processing: 'default',
  completed: 'success',
  failed: 'destructive',
} as const;

export interface TasksContentProps {
  state: TableCardState;
  rows: TaskResponse[];
  detail?: TaskResponse;
  total: number;
  counts?: TaskStatsResponse;
  search: Search;
  onChange: (patch: Partial<Search>) => void;
  onRefresh: () => void;
  stale?: boolean;
  refreshing?: boolean;
  onRetry?: (id: number) => void;
  retrying?: boolean;
  retryFailed?: boolean;
  canPreview?: boolean;
}

export function TasksContent({
  rows,
  detail,
  total,
  counts,
  state,
  search,
  onChange,
  onRefresh,
  stale,
  refreshing,
  onRetry,
  retrying,
  retryFailed,
  canPreview,
}: TasksContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'operations.tasks' });
  const row = rows.find((task) => task.id === search.open);
  const selected = detail && (!row || (detail.version ?? 0) >= (row.version ?? 0)) ? detail : row;
  const typeLabel = (type: string) => t('types.' + type, { defaultValue: type });
  const when = (value?: string) => formatDateTime(value, i18n.language) || '—';
  const open = (task: TaskResponse) => onChange({ open: task.id });
  const status = (task: TaskResponse) => <Badge variant={tones[task.status]}>{t(task.status)}</Badge>;
  const progress = (task: TaskResponse) =>
    task.progress
      ? t('progress', {
          done: task.progress.passed + task.progress.failed + task.progress.skipped,
          total: task.progress.total,
        })
      : '—';
  const columns: ColumnDef<TaskResponse>[] = [
    {
      id: 'task',
      header: t('task'),
      cell: ({ row }) => (
        <button className={ROW_LINK_CLASS} type="button" onClick={() => open(row.original)}>
          {typeLabel(row.original.type)} <span className="text-muted-foreground">#{row.original.id}</span>
        </button>
      ),
    },
    { id: 'state', header: t('status'), cell: ({ row }) => status(row.original) },
    {
      id: 'progress',
      header: t('checked'),
      cell: ({ row }) => <span className="tabular-nums">{progress(row.original)}</span>,
    },
    {
      id: 'attempts',
      header: t('attempts'),
      cell: ({ row }) => (
        <span className="tabular-nums">
          {row.original.attempts} / {row.original.maxAttempts}
        </span>
      ),
    },
    {
      id: 'created',
      header: t('createdAt'),
      cell: ({ row }) => (
        <time className="tabular-nums text-muted-foreground">{when(row.original.createdAt)}</time>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader
        title={t('title')}
        className="shrink-0"
        actions={
          <Button variant="outline" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" className="size-4" />
            {t('refresh')}
          </Button>
        }
      />
      <Card className="shrink-0">
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('status')}>
            {TASK_STATES.map((name) => {
              const active = name === search.status;
              return (
                <Button
                  key={name}
                  size="sm"
                  aria-pressed={active}
                  variant={active ? 'primary' : 'outline'}
                  onClick={() => onChange({ status: active ? undefined : name, page: 1, open: undefined })}
                >
                  {t(name)}{' '}
                  {counts ? (
                    <span className="tabular-nums">{counts[name]}</span>
                  ) : (
                    <Skeleton className="h-4 w-6" />
                  )}
                </Button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Label className="sr-only" htmlFor="task-type">
              {t('type')}
            </Label>
            <Select
              value={search.type ?? 'all'}
              onValueChange={(value) =>
                onChange({ type: TASK_TYPES.find((type) => type === value), page: 1, open: undefined })
              }
            >
              <SelectTrigger className="w-52" id="task-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('all')}</SelectItem>
                {TASK_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {typeLabel(type)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {search.status || search.type ? (
            <ClearFiltersButton onClick={() => onChange({ page: 1, status: undefined, type: undefined })}>
              {t('clear')}
            </ClearFiltersButton>
          ) : null}
        </CardContent>
      </Card>
      {stale ? <Alert variant="warning">{t('stale')}</Alert> : null}
      <TableCard
        data-testid="tasks"
        state={state}
        refreshing={refreshing}
        rows={rows}
        columns={columns}
        columnClassNames={{ progress: 'max-md:hidden', attempts: 'max-sm:hidden', created: 'max-lg:hidden' }}
        empty={{ title: t(search.type || search.status ? 'noMatches' : 'empty') }}
        errorMessage={t('error')}
        onRetry={onRefresh}
        onRowClick={open}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount: total,
          onPageChange: (page) => onChange({ page, open: undefined }),
          onPageSizeChange: (pageSize) => onChange({ pageSize, page: 1, open: undefined }),
        }}
      />
      {selected ? (
        <Dialog
          open
          onOpenChange={(visible) => {
            if (!visible) onChange({ open: undefined });
          }}
        >
          <DialogContent closeLabel={t('close')}>
            <DialogHeader>
              <DialogTitle>
                {typeLabel(selected.type)} #{selected.id}
              </DialogTitle>
              <DialogDescription asChild>
                <div>{status(selected)}</div>
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-2 gap-3 text-sm tabular-nums">
              <dt>{t('attempts')}</dt>
              <dd>
                {selected.attempts} / {selected.maxAttempts}
              </dd>
              {(['createdAt', 'startedAt', 'nextAttemptAt', 'finishedAt'] as const).map((field) =>
                selected[field] ? (
                  <div className="contents" key={field}>
                    <dt>{t(field)}</dt>
                    <dd>{when(selected[field])}</dd>
                  </div>
                ) : null,
              )}
              {selected.progress ? (
                <>
                  <dt>{t('checked')}</dt>
                  <dd>{progress(selected)}</dd>
                  <dt>{t('outcomes')}</dt>
                  <dd>{t('summary', { ...selected.progress })}</dd>
                </>
              ) : null}
              {selected.lastError ? (
                <>
                  <dt>{t('lastError')}</dt>
                  <dd>{t(selected.lastError)}</dd>
                </>
              ) : null}
            </dl>
            {retryFailed ? <Alert variant="destructive">{t('retryFailed')}</Alert> : null}
            {selected.retryable && onRetry ? (
              <Button disabled={retrying} onClick={() => onRetry(selected.id)}>
                {t('retry')}
              </Button>
            ) : null}
            {selected.type === 'user-sync-preview' && canPreview ? (
              <Button asChild>
                <Link to="/operations/user-sync" search={{ task: selected.id }}>
                  {t('preview')}
                </Link>
              </Button>
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
