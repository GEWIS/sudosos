import {
  CardTitle,
  cn,
  type CellContext,
  type ColumnDef,
  type HeaderContext,
} from '@sudosos/ui';
import { Info } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TableCard, type TableCardState } from '../../../../lib/TableCard';
import {
  nextSortParam,
  pageRows,
  resolveSort,
  sortRows,
  type SortableColumn,
} from '../../hooks/table.pure';
import type { DebtTabProps } from './tab-props';

export type DebtListState = TableCardState;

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
  rowContent?: 'text' | 'control';
  skeletonRows?: number;
}

function DebtHeader<TRow>({ column }: HeaderContext<TRow, unknown>) {
  return (column.columnDef.meta as DebtColumn<TRow>).header;
}

function DebtCell<TRow>({ column, row }: CellContext<TRow, unknown>) {
  const definition = column.columnDef.meta as DebtColumn<TRow>;
  return (
    <div
      className={cn(
        'flex items-center',
        definition.align === 'right' && 'justify-end tabular-nums',
      )}
    >
      {definition.cell(row.original)}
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
  skeletonRows,
}: DebtListCardProps<TRow>) {
  const { i18n } = useTranslation();
  const [localSort, setLocalSort] = useState(defaultSort);
  const currentSort = resolveSort(tab ? tab.search.sort : localSort, columns, defaultSort);
  const sorted = sortRows(rows, columns, currentSort, i18n.language);
  const shown = pageRows(
    sorted,
    tab?.search.page ?? 1,
    tab?.search.pageSize ?? Math.max(1, rows.length),
  );
  const tableColumns: ColumnDef<TRow>[] = columns.map((column) => ({
    id: column.id,
    meta: column,
    header: DebtHeader,
    cell: DebtCell,
  }));

  return (
    <TableCard
      columnClassNames={Object.fromEntries(
        columns.map(({ id, align, narrow }) => [
          id,
          cn(align === 'right' && 'text-right', narrow && 'w-px'),
        ]),
      )}
      columns={tableColumns}
      data-testid={testId}
      empty={{ title: emptyMessage }}
      errorMessage={errorMessage}
      footer={
        footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3">
            {footer}
          </div>
        ) : null
      }
      header={
        <>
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
        </>
      }
      onRetry={onRetry}
      onRowClick={onRowClick}
      pagination={
        tab
          ? {
              page: shown.page,
              pageSize: tab.search.pageSize,
              totalCount: rows.length,
              onPageChange: (page) => tab.onSearchChange({ page }),
              onPageSizeChange: (pageSize) => tab.onSearchChange({ pageSize }),
            }
          : undefined
      }
      rows={shown.rows}
      skeletonClassNames={Object.fromEntries(columns.map(({ id, skeleton }) => [id, skeleton]))}
      skeletonRows={skeletonRows}
      sorting={{
        columnIds: columns.filter(({ sortValue }) => sortValue).map(({ id }) => id),
        current: currentSort,
        onSort: (id) => {
          const next = nextSortParam(currentSort, id, columns);
          if (tab) tab.onSearchChange({ sort: next });
          else setLocalSort(next);
        },
      }}
      state={state}
      tallRows={rowContent === 'control'}
    />
  );
}
