import type { UserSyncCategory, UserSyncCounts, UserSyncPhase } from '../hooks/user-sync.pure';
import type { UserSyncPreviewResponse, UserSyncPreviewSource, UserSyncResultUser } from '@sudosos/api';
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
  DialogTrigger,
  EmptyState,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type ColumnDef,
} from '@sudosos/ui';
import { TableCard } from '../../../lib/TableCard';
import type { TablePageSize } from '../../../lib/table-search.pure';
import { Link } from '@tanstack/react-router';
import { CircleHelp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  USER_SYNC_CATEGORIES,
  USER_SYNC_SOURCE_OPTIONS,
  userSyncCounts,
  userSyncDisplayName,
  userSyncPhase as derivePhase,
  userSyncRunLabelKey,
} from '../hooks/user-sync.pure';

export interface UserSyncContentProps {
  source: UserSyncPreviewSource;
  onSourceChange: (source: UserSyncPreviewSource) => void;
  onRun: () => void;
  onRetry: () => void;
  pending: boolean;
  data: UserSyncPreviewResponse | null;
  error: string | null;
  announcement: string;
  canOpenUsers: boolean;
  paging?: {
    loading: boolean;
    outcome: UserSyncCategory;
    page: number;
    pageSize: TablePageSize;
    onOutcome: (category: UserSyncCategory) => void;
    onPage: (page: number) => void;
    onSize: (pageSize: TablePageSize) => void;
  };
}

const CATEGORY_TONE: Record<UserSyncCategory, 'success' | 'destructive' | 'neutral'> = {
  passed: 'success',
  failed: 'destructive',
  skipped: 'neutral',
};

function countLabelKey(category: UserSyncCategory): string {
  return `operations.userSync.summary.${category}`;
}

function countAriaKey(category: UserSyncCategory): string {
  return `operations.userSync.summary.${category}Label`;
}

function tabKey(category: UserSyncCategory): string {
  return `operations.userSync.tabs.${category}`;
}

function emptyKey(category: UserSyncCategory): string {
  return `operations.userSync.table.empty.${category}`;
}

function SyncCountCard({
  category,
  value,
  loading,
}: {
  category: UserSyncCategory;
  value: number | null;
  loading: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Card aria-label={t(countAriaKey(category))} data-testid={`user-sync-count-${category}`} role="group">
      <CardContent className="flex items-center justify-between gap-3 p-3">
        <span className="text-sm text-muted-foreground">{t(countLabelKey(category))}</span>
        {loading ? (
          <Skeleton className="h-6 w-10" />
        ) : (
          <span className="text-xl font-semibold leading-6 tabular-nums">{value ?? 0}</span>
        )}
      </CardContent>
    </Card>
  );
}

function UserSyncSummary({ counts, loading }: { counts: UserSyncCounts; loading: boolean }) {
  return (
    <div className="grid shrink-0 gap-3 sm:grid-cols-3" data-testid="user-sync-summary">
      {USER_SYNC_CATEGORIES.map((category) => (
        <SyncCountCard
          category={category}
          key={category}
          loading={loading}
          value={loading ? null : counts[category]}
        />
      ))}
    </div>
  );
}

function UserSyncTable({
  category,
  paging,
  total,
  users,
  canOpenUsers,
}: {
  category: UserSyncCategory;
  paging?: UserSyncContentProps['paging'];
  total: number;
  users: readonly UserSyncResultUser[];
  canOpenUsers: boolean;
}) {
  const { t } = useTranslation();
  const columns: ColumnDef<UserSyncResultUser>[] = [
    {
      id: 'name',
      header: t('operations.userSync.table.name'),
      cell: ({ row }) => {
        const user = row.original;
        const name = userSyncDisplayName(user);
        if (!canOpenUsers || !user.type) return <span className="font-medium text-foreground">{name}</span>;
        return (
          <Link
            className="font-medium text-foreground underline-offset-4 transition-colors hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            params={{ userId: String(user.id) }}
            to="/users/$userId"
          >
            {name}
          </Link>
        );
      },
    },
    {
      id: 'type',
      header: t('operations.userSync.table.type'),
      cell: ({ row }) =>
        row.original.type ? (
          <Badge variant="neutral">
            {t('users.types.' + row.original.type, { defaultValue: row.original.type })}
          </Badge>
        ) : (
          '—'
        ),
    },
    {
      id: 'id',
      header: t('operations.userSync.table.id'),
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{row.original.id}</span>,
    },
  ];

  return (
    <TableCard
      data-testid={`user-sync-table-${category}`}
      state={paging?.loading ? 'loading' : 'loaded'}
      columns={columns}
      rows={users}
      empty={{ title: t(emptyKey(category)) }}
      errorMessage={t('operations.userSync.errors.run')}
      onRetry={() => paging?.onPage(1)}
      pagination={
        paging && total > 0
          ? {
              page: paging.page,
              pageSize: paging.pageSize,
              totalCount: total,
              onPageChange: paging.onPage,
              onPageSizeChange: paging.onSize,
            }
          : undefined
      }
    />
  );
}

function UserSyncResults({
  data,
  canOpenUsers,
  paging,
}: {
  paging?: UserSyncContentProps['paging'];
  data: UserSyncPreviewResponse;
  canOpenUsers: boolean;
}) {
  const { t } = useTranslation();
  const counts = userSyncCounts(data);
  if (counts.total === 0) {
    return (
      <EmptyState
        data-testid="user-sync-empty"
        description={t('operations.userSync.emptyDescription')}
        title={t('operations.userSync.emptyTitle')}
      />
    );
  }
  return (
    <Tabs
      className="flex min-h-0 flex-1 flex-col"
      defaultValue="passed"
      variant="underline"
      value={paging?.outcome}
      onValueChange={(value) => {
        const outcome = USER_SYNC_CATEGORIES.find((category) => category === value);
        if (outcome) paging?.onOutcome(outcome);
      }}
    >
      <TabsList
        aria-label={t('operations.userSync.tabs.label')}
        className="w-fit shrink-0"
        variant="underline"
      >
        {USER_SYNC_CATEGORIES.map((category) => (
          <TabsTrigger key={category} value={category}>
            <span>{t(tabKey(category))}</span>
            <Badge variant={CATEGORY_TONE[category]}>{counts[category]}</Badge>
          </TabsTrigger>
        ))}
      </TabsList>
      {USER_SYNC_CATEGORIES.map((category) => (
        <TabsContent className="mt-3 flex min-h-0 flex-1 flex-col" key={category} value={category}>
          <UserSyncTable
            canOpenUsers={canOpenUsers}
            category={category}
            paging={paging}
            total={counts[category]}
            users={data.records.filter((row) => row.outcome === category)}
          />
        </TabsContent>
      ))}
    </Tabs>
  );
}

function UserSyncSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="user-sync-skeleton">
      <div className="inline-flex w-fit shrink-0 items-center gap-1 border-b border-border">
        {USER_SYNC_CATEGORIES.map((category) => (
          <div className="flex items-center gap-2 px-3.5 py-2.5" key={category}>
            <span className="text-sm font-medium text-muted-foreground">{t(tabKey(category))}</span>
            <Skeleton className="h-5 w-6 rounded-full" />
          </div>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border">
        <div className="flex h-9 shrink-0 items-center gap-8 border-b border-border bg-muted/50 px-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-3 w-10" />
        </div>
        <div className="flex items-center gap-8 px-4 py-2.5">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-5 w-10" />
        </div>
      </div>
    </div>
  );
}

function UserSyncExplanation() {
  const { t } = useTranslation();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <CircleHelp aria-hidden="true" className="size-4" />
          {t('operations.userSync.explanation.trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('operations.userSync.explanation.close')}>
        <DialogHeader>
          <DialogTitle>{t('operations.userSync.explanation.title')}</DialogTitle>
          <DialogDescription>{t('operations.userSync.explanation.intro')}</DialogDescription>
        </DialogHeader>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-muted-foreground">
          <li>{t('operations.userSync.explanation.fetch')}</li>
          <li>{t('operations.userSync.explanation.passed')}</li>
          <li>{t('operations.userSync.explanation.failed')}</li>
          <li>{t('operations.userSync.explanation.skipped')}</li>
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export function UserSyncContent({
  source,
  onSourceChange,
  onRun,
  onRetry,
  pending,
  data,
  error,
  announcement,
  canOpenUsers,
  paging,
}: UserSyncContentProps) {
  const { t } = useTranslation();
  const phase: UserSyncPhase = derivePhase(pending, data !== null);
  const counts = userSyncCounts(data);
  const hasData = data !== null;
  const statusText = phase === 'refreshing'
    ? [t('operations.userSync.refreshing'), announcement].filter(Boolean).join(' ')
    : announcement;

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid="user-sync-content"
      data-viewport-fit=""
    >
      <PageHeader
        actions={<UserSyncExplanation />}
        className="shrink-0"
        title={t('operations.userSync.title')}
      />
      <Card className="shrink-0" data-testid="user-sync-controls">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
          <div className="flex w-full flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor="user-sync-source">{t('operations.userSync.sourceLabel')}</Label>
            <Select
              disabled={pending}
              onValueChange={(value) => {
                if (value === 'ALL' || value === 'LDAP' || value === 'GEWISDB') {
                  onSourceChange(value);
                }
              }}
              value={source}
            >
              <SelectTrigger id="user-sync-source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {USER_SYNC_SOURCE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button disabled={pending} onClick={onRun} type="button">
            {t(userSyncRunLabelKey(hasData))}
          </Button>
          <p
            aria-live="polite"
            className={pending ? 'self-center text-sm text-muted-foreground' : 'sr-only'}
            role="status"
          >
            {statusText}
          </p>
        </CardContent>
      </Card>
      {error ? (
        <Alert
          className="shrink-0"
          data-testid="user-sync-error"
          title={t('operations.userSync.errors.run')}
          variant="destructive"
        >
          <div className="flex flex-col items-start gap-2">
            <span>{error}</span>
            <Button disabled={pending} onClick={onRetry} size="sm" variant="outline">
              {t('operations.userSync.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}
      {phase === 'loading' ? (
        <div
          aria-busy="true"
          className="flex min-h-64 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-hidden"
          data-testid="user-sync-results"
        >
          <UserSyncSummary counts={counts} loading />
          <UserSyncSkeleton />
        </div>
      ) : null}
      {(phase === 'loaded' || phase === 'refreshing') && data ? (
        <div
          className="flex min-h-64 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-hidden"
          data-testid="user-sync-results"
        >
          <UserSyncSummary counts={counts} loading={false} />
          <UserSyncResults canOpenUsers={canOpenUsers} data={data} paging={paging} />
        </div>
      ) : null}
    </div>
  );
}
