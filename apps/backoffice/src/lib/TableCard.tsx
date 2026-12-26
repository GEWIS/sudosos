import {
  Alert,
  Button,
  Card,
  CardContent,
  cn,
  DataTable,
  EmptyState,
  type ColumnDef,
  type DataTableSorting,
} from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PaginationFooter, type PaginationFooterProps } from './PaginationFooter';

export const ROW_LINK_CLASS =
  'font-medium text-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none';

export type TableCardState = 'loading' | 'error' | 'loaded';

export interface TableCardProps<TRow> {
  state: TableCardState;
  refreshing?: boolean;
  columns: ColumnDef<TRow>[];
  rows: readonly TRow[];
  tallRows?: boolean;
  skeletonRows?: number;
  skeletonClassNames?: Readonly<Record<string, string>>;
  columnClassNames?: Readonly<Record<string, string>>;
  sorting?: DataTableSorting;
  onRowClick?: (row: TRow) => void;
  isRowClickable?: (row: TRow) => boolean;
  empty: { title: string; description?: string; action?: ReactNode };
  errorMessage: string;
  onRetry: () => void;
  header?: ReactNode;
  footer?: ReactNode;
  pagination?: Omit<PaginationFooterProps, 'state' | 'data-testid'>;
  'data-testid'?: string;
}

export function TableCard<TRow>({
  state,
  refreshing = false,
  columns,
  rows,
  tallRows,
  skeletonRows,
  skeletonClassNames,
  columnClassNames,
  sorting,
  onRowClick,
  isRowClickable,
  empty,
  errorMessage,
  onRetry,
  header,
  footer,
  pagination,
  'data-testid': testId,
}: TableCardProps<TRow>) {
  const { t } = useTranslation();
  const part = (name: string) => (testId ? `${testId}-${name}` : undefined);
  return (
    <Card
      aria-busy={state === 'loading' || refreshing}
      className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
      data-testid={testId}
    >
      {header}
      <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
        {state === 'error' ? (
          <div
            className="flex min-h-64 flex-col items-start justify-center gap-4 p-6 lg:flex-1"
            data-testid={part('error')}
          >
            <Alert className="w-full" role="alert" variant="destructive">
              {errorMessage}
            </Alert>
            <Button onClick={onRetry} variant="outline">
              {t('app.retry')}
            </Button>
          </div>
        ) : (
          <div
            className={cn(
              '@container relative min-h-64 transition-opacity motion-reduce:transition-none lg:min-h-0 lg:flex-1',
              state === 'loading' ? 'overflow-hidden' : 'overflow-auto',
              refreshing && 'opacity-60',
            )}
            data-testid={state === 'loading' ? part('loading') : undefined}
          >
            {state === 'loading' || refreshing ? (
              <p className="sr-only" role="status">
                {t(state === 'loading' ? 'app.loading' : 'table.refreshing')}
              </p>
            ) : null}
            <DataTable
              columnClassNames={columnClassNames}
              columns={columns}
              data={rows as TRow[]}
              emptyMessage={
                <div className="sticky left-0 w-[100cqw]">
                  <EmptyState
                    action={empty.action}
                    className="border-0 bg-transparent"
                    description={empty.description}
                    title={empty.title}
                  />
                </div>
              }
              inCard
              isRowClickable={isRowClickable}
              loading={state === 'loading'}
              onRowClick={onRowClick}
              skeletonClassNames={skeletonClassNames}
              skeletonRows={skeletonRows}
              sorting={sorting}
              tallRows={tallRows}
            />
          </div>
        )}
        {footer}
        {pagination ? (
          <PaginationFooter {...pagination} data-testid={part('pagination')} state={state} />
        ) : null}
      </CardContent>
    </Card>
  );
}
