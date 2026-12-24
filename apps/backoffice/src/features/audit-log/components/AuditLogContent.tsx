import { MaintenanceNotice } from '@sudosos/auth';
import { Alert, Button, Card, CardContent, cn, EmptyState, PageHeader } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { PaginationFooter } from '../../../lib/PaginationFooter';
import { hasActiveFilters, PAGE_SIZES, type PageSize } from '../hooks/search.pure';
import { AuditLogFilters, type AuditLogFiltersProps } from './AuditLogFilters';
import { AuditLogTable, AuditLogTableSkeleton, type AuditLogTableProps } from './AuditLogTable';

export type AuditLogState = 'loading' | 'loaded' | 'error' | 'maintenance' | 'noAccess';

export interface AuditLogContentProps
  extends AuditLogFiltersProps,
    Omit<AuditLogTableProps, 'open'> {
  state: AuditLogState;
  totalCount: number;
  refreshing?: boolean;
  refreshFailed?: boolean;
  onRetry: () => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: PageSize) => void;
}

export function AuditLogContent({
  state,
  totalCount,
  refreshing = false,
  refreshFailed = false,
  onRetry,
  onPageChange,
  onPageSizeChange,
  search,
  canReadPeople,
  personName,
  onFilter,
  onPickPerson,
  onClear,
  entries,
  ...tableProps
}: AuditLogContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));

  if (state === 'noAccess' || state === 'maintenance') {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('title')} />
        {state === 'maintenance' ? (
          <MaintenanceNotice />
        ) : (
          <EmptyState description={t('noAccess.description')} title={t('noAccess.title')} />
        )}
      </div>
    );
  }

  const filtered = hasActiveFilters(search);

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader className="shrink-0" title={t('title')} />
      <AuditLogFilters
        canReadPeople={canReadPeople}
        onClear={onClear}
        onFilter={onFilter}
        onPickPerson={onPickPerson}
        personName={personName}
        search={search}
      />

      {refreshFailed ? (
        <Alert className="shrink-0" role="alert" variant="warning">
          <div className="flex flex-wrap items-center gap-3">
            <span>{t('table.refreshError')}</span>
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {t('actions.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}

      <Card
        aria-busy={state === 'loading' || refreshing}
        className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
        data-testid="audit-log-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div
            className={cn(
              'min-h-[26.25rem] overflow-auto transition-opacity motion-reduce:transition-none lg:min-h-0 lg:flex-1',
              refreshing && 'opacity-60',
            )}
          >
            {state === 'loading' ? (
              <AuditLogTableSkeleton />
            ) : state === 'error' ? (
              <div className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6">
                <Alert className="w-full" role="alert" variant="destructive">
                  {t('table.loadError')}
                </Alert>
                <Button onClick={onRetry} type="button" variant="outline">
                  {t('actions.retry')}
                </Button>
              </div>
            ) : entries.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  description={filtered ? t('table.noMatchesDescription') : undefined}
                  title={t(filtered ? 'table.noMatchesTitle' : 'table.emptyTitle')}
                />
              </div>
            ) : (
              <AuditLogTable entries={entries} open={search.open} {...tableProps} />
            )}
          </div>
          <PaginationFooter
            data-testid="audit-log-pagination"
            labels={{
              summary: t('table.pageSummary', { page: search.page, totalPages, count: totalCount }),
              pageSize: t('table.pageSize'),
              navigation: t('table.paginationNav'),
              previous: t('actions.previous'),
              next: t('actions.next'),
              goToPage: (page) => t('table.goToPage', { page }),
            }}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            page={search.page}
            pageSize={search.pageSize}
            pageSizes={PAGE_SIZES}
            state={state}
            totalPages={totalPages}
          />
        </CardContent>
      </Card>
    </div>
  );
}
