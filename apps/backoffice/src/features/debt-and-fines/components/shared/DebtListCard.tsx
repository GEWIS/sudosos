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
import { DEBT_PAGE_SIZES } from '../../hooks/search.pure';
import {
  nextSortParam,
  pageRows,
  resolveSort,
  sortRows,
  type SortableColumn,
} from '../../hooks/table.pure';
import type { DebtTabProps } from './tab-props';

export type DebtListState = 'loading' | 'error' | 'loaded';

export interface DebtColumn<TRow> extends SortableColumn<TRow> {
  header: ReactNode;
  cell: (row: TRow) => ReactNode;
  skeleton: string;
  align?: 'right';
  narrow?: boolean;
}

export interface DebtListCardProps<TRow> {
  testId: string;
  state: DebtListState;
  columns: readonly DebtColumn<TRow>[];
  rows: readonly TRow[];
  defaultSort: string;
  tab?: Pick<DebtTabProps, 'search' | 'onSearchChange'>;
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
  rowContent?: keyof typeof CONTENT_HEIGHT;
  skeletonRows?: number;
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
  tab,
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
  rowContent = 'text',
  skeletonRows = 8,
}: DebtListCardProps<TRow>) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common' });
  const [localSort, setLocalSort] = useState(defaultSort);
  const currentSort = resolveSort(tab ? tab.search.sort : localSort, columns, defaultSort);
  const sorted = sortRows(rows, columns, currentSort, i18n.language);
  const shown = pageRows(
    sorted,
    tab?.search.page ?? 1,
    tab?.search.pageSize ?? Math.max(1, rows.length),
  );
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
    <Card className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1" data-testid={testId}>
      {tab ? <CardTitle className="sr-only">{title}</CardTitle> : null}
      {!tab || summary !== undefined || actions ? (
        <div
          className={cn(
            'flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-6',
            tab ? 'py-2.5' : 'min-h-16 py-3',
          )}
        >
          {tab ? null : <CardTitle>{title}</CardTitle>}
          {summary !== undefined ? (
            <p className="min-h-5 text-sm font-medium tabular-nums">
              {state === 'loaded' ? summary : null}
            </p>
          ) : null}
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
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
      <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
        {state === 'error' ? (
          <div
            className="flex min-h-48 flex-col items-start justify-center gap-4 p-6 lg:flex-1"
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
            className="relative min-h-0 overflow-auto lg:flex-1"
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
                onSort: (id) => {
                  const next = nextSortParam(currentSort, id, columns);
                  if (tab) tab.onSearchChange({ sort: next });
                  else setLocalSort(next);
                },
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
        {tab ? (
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
            onPageChange={(page) => tab.onSearchChange({ page })}
            onPageSizeChange={(pageSize) => tab.onSearchChange({ pageSize })}
            page={shown.page}
            pageSize={tab.search.pageSize}
            pageSizes={DEBT_PAGE_SIZES}
            state={state}
            totalPages={shown.totalPages}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
