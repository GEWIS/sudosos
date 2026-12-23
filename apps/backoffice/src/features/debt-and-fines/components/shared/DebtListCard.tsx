import {
  Alert,
  Button,
  Card,
  CardContent,
  CardTitle,
  cn,
  DataTable,
  Skeleton,
  type CellContext,
  type ColumnDef,
  type HeaderContext,
} from '@sudosos/ui';
import { Info } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PaginationFooter } from '../../../../lib/PaginationFooter';
import { DEBT_PAGE_SIZES, type DebtPageSize } from '../../hooks/search.pure';
import {
  nextSortParam,
  pageRows,
  resolveSort,
  sortRows,
  type SortableColumn,
} from '../../hooks/table.pure';
import { CompactPager } from './CompactPager';

export type DebtListState = 'loading' | 'error' | 'loaded';

export interface DebtColumn<TRow> extends SortableColumn<TRow> {
  header: ReactNode;
  cell: (row: TRow) => ReactNode;
  skeleton: string;
  align?: 'right';
  narrow?: boolean;
}

export interface DebtListPaging {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: DebtPageSize) => void;
}

export interface DebtListCardProps<TRow> {
  testId: string;
  state: DebtListState;
  columns: readonly DebtColumn<TRow>[];
  rows: readonly TRow[];
  defaultSort: string;
  sort?: string;
  onSortChange?: (sort: string) => void;
  emptyMessage: string;
  errorMessage: string;
  onRetry: () => void;
  onRowClick?: (row: TRow) => void;
  title: string;
  summary?: string;
  explanation?: string;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  paging?: DebtListPaging;
  rowContent?: keyof typeof CONTENT_HEIGHT;
  skeletonRows?: number;
  fill?: boolean;
}

interface DebtColumnMeta<TRow> {
  column: DebtColumn<TRow>;
  contentHeight: string;
}

interface DebtTableRow<TRow> {
  row: TRow | null;
}

const CONTENT_HEIGHT = { text: 'min-h-6', control: 'min-h-8' } as const;

function DebtHeader<TRow>({ column }: HeaderContext<DebtTableRow<TRow>, unknown>) {
  return (column.columnDef.meta as DebtColumnMeta<TRow>).column.header;
}

function DebtCell<TRow>({ column, row }: CellContext<DebtTableRow<TRow>, unknown>) {
  const { column: definition, contentHeight } = column.columnDef.meta as DebtColumnMeta<TRow>;
  return (
    <div
      className={cn(
        'flex items-center',
        contentHeight,
        definition.align === 'right' && 'justify-end text-right tabular-nums',
      )}
    >
      {row.original.row === null ? (
        <Skeleton className={cn('h-5', definition.skeleton)} />
      ) : (
        definition.cell(row.original.row)
      )}
    </div>
  );
}

export function DebtListCard<TRow>({
  testId,
  state,
  columns,
  rows,
  defaultSort,
  sort,
  onSortChange,
  emptyMessage,
  errorMessage,
  onRetry,
  onRowClick,
  title,
  summary,
  explanation,
  description,
  actions,
  footer,
  paging,
  rowContent = 'text',
  skeletonRows = 8,
  fill = true,
}: DebtListCardProps<TRow>) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common' });
  const [localSort, setLocalSort] = useState(defaultSort);
  const currentSort = resolveSort(onSortChange ? sort : localSort, columns, defaultSort);
  const sorted = sortRows(rows, columns, currentSort, i18n.language);
  const shown = pageRows(sorted, paging?.page ?? 1, paging?.pageSize ?? Math.max(1, rows.length));
  const tableRows: DebtTableRow<TRow>[] =
    state === 'loading'
      ? Array.from({ length: skeletonRows }, () => ({ row: null }))
      : shown.rows.map((row) => ({ row }));

  const tableColumns: ColumnDef<DebtTableRow<TRow>>[] = columns.map((column) => ({
    id: column.id,
    meta: { column, contentHeight: CONTENT_HEIGHT[rowContent] } satisfies DebtColumnMeta<TRow>,
    header: DebtHeader,
    cell: DebtCell,
  }));

  return (
    <Card
      className={cn('flex flex-col overflow-hidden', fill && 'lg:min-h-0 lg:flex-1')}
      data-testid={testId}
    >
      <div className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <CardTitle>{title}</CardTitle>
          {summary !== undefined && state === 'loaded' ? (
            <p className="text-sm tabular-nums text-muted-foreground">{summary}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {explanation ? (
        <p
          className="flex shrink-0 items-start gap-2.5 border-b border-border bg-muted px-6 py-3 text-sm font-medium text-foreground"
          role="note"
        >
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-text" />
          {explanation}
        </p>
      ) : null}
      {description ? (
        <div className="shrink-0 border-b border-border px-6 py-3 text-sm text-muted-foreground">
          {description}
        </div>
      ) : null}
      <CardContent
        className={cn('flex flex-col justify-between p-0', fill && 'lg:min-h-0 lg:flex-1')}
      >
        {state === 'error' ? (
          <div
            className={cn(
              'flex min-h-48 flex-col items-start justify-center gap-4 p-6',
              fill && 'lg:flex-1',
            )}
            data-testid={`${testId}-error`}
          >
            <Alert className="w-full" variant="destructive">
              {errorMessage}
            </Alert>
            <Button onClick={onRetry} type="button" variant="outline">
              {t('retry')}
            </Button>
          </div>
        ) : (
          <div
            aria-busy={state === 'loading'}
            className={cn('min-h-0 overflow-auto', fill && 'lg:flex-1')}
            data-testid={state === 'loading' ? `${testId}-loading` : undefined}
          >
            <DataTable
              className="overflow-visible rounded-none border-0"
              columnClassNames={Object.fromEntries(
                columns.map(({ id, align, narrow }, index) => [
                  id,
                  cn(
                    align === 'right' && 'text-right',
                    narrow && 'w-px',
                    index === 0 && 'pl-6',
                    index === columns.length - 1 && 'pr-6',
                  ),
                ]),
              )}
              columns={tableColumns}
              data={tableRows}
              dense
              emptyMessage={emptyMessage}
              onRowClick={
                onRowClick && state === 'loaded'
                  ? ({ row }) => {
                      if (row !== null) onRowClick(row);
                    }
                  : undefined
              }
              sorting={{
                columnIds: columns.filter(({ sortValue }) => sortValue).map(({ id }) => id),
                current: currentSort,
                onSort: (id) =>
                  (onSortChange ?? setLocalSort)(nextSortParam(currentSort, id, columns)),
              }}
              stickyHeader
            />
          </div>
        )}
        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3">
            {footer}
          </div>
        ) : null}
        {paging?.onPageSizeChange ? (
          <PaginationFooter
            data-testid={`${testId}-pagination`}
            labels={{
              summary: t('pagination.summary', {
                page: shown.page,
                totalPages: shown.totalPages,
                count: rows.length,
              }),
              pageSize: t('pagination.pageSize'),
              navigation: t('pagination.navigation'),
              previous: t('pagination.previous'),
              next: t('pagination.next'),
              goToPage: (page) => t('pagination.goToPage', { page }),
            }}
            onPageChange={paging.onPageChange}
            onPageSizeChange={paging.onPageSizeChange}
            page={shown.page}
            pageSize={paging.pageSize as DebtPageSize}
            pageSizes={DEBT_PAGE_SIZES}
            state={state}
            totalPages={shown.totalPages}
          />
        ) : paging && state === 'loaded' && shown.totalPages > 1 ? (
          <CompactPager
            label={title}
            onPageChange={paging.onPageChange}
            page={shown.page}
            totalCount={rows.length}
            totalPages={shown.totalPages}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
