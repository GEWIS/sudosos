import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type CellContext,
  type ColumnDef,
  type HeaderContext,
} from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown } from 'lucide-react';
import { cn } from '../lib/cn';
import { Skeleton } from './Skeleton';

export type { CellContext, ColumnDef, HeaderContext };

export interface DataTableSort {
  id: string;
  direction: 'asc' | 'desc';
}

export interface DataTableSorting {
  columnIds: readonly string[];
  current: DataTableSort;
  onSort: (columnId: string) => void;
}

export interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  emptyMessage?: ReactNode;
  className?: string;
  dense?: boolean;
  inCard?: boolean;
  tallRows?: boolean;
  loading?: boolean;
  skeletonRows?: number;
  skeletonClassNames?: Readonly<Record<string, string>>;
  stickyHeader?: boolean;
  onRowClick?: (row: TData) => void;
  isRowClickable?: (row: TData) => boolean;
  columnClassNames?: Readonly<Record<string, string>>;
  sorting?: DataTableSorting;
}

const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, [role="button"]';

function SortButton({
  active,
  children,
  onClick,
}: {
  active: DataTableSort['direction'] | null;
  children: ReactNode;
  onClick: () => void;
}) {
  const Icon = active === 'asc' ? ArrowUp : active === 'desc' ? ArrowDown : ChevronsUpDown;
  return (
    <button
      className={cn(
        'group/sort -mx-1.5 inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none',
        active && 'text-foreground',
      )}
      onClick={onClick}
      type="button"
    >
      {children}
      <Icon
        aria-hidden="true"
        className={cn(
          'size-3.5 shrink-0',
          !active && 'opacity-40 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100',
        )}
      />
    </button>
  );
}

export function DataTable<TData, TValue>({
  columns,
  data,
  emptyMessage = 'No records found.',
  className,
  inCard = false,
  dense = inCard,
  tallRows = false,
  loading = false,
  skeletonRows = 8,
  skeletonClassNames,
  stickyHeader = inCard,
  onRowClick,
  isRowClickable,
  columnClassNames,
  sorting,
}: DataTableProps<TData, TValue>) {
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table v8 useReactTable is isolated in this single @sudosos/ui wrapper without React Compiler
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const showChevron = inCard && onRowClick !== undefined;
  const edge = inCard && 'first:pl-6 last:pr-6';
  const cellPadding = inCard ? 'px-3 py-2' : dense ? 'px-4 py-2.5' : 'p-4';
  const rowHeight = inCard && (tallRows ? 'h-14' : 'h-11');
  const columnCount = table.getVisibleLeafColumns().length + (showChevron ? 1 : 0);

  return (
    <div
      aria-busy={loading || undefined}
      className={cn(
        'w-full',
        inCard ? 'overflow-visible' : 'overflow-x-auto rounded-md border border-border',
        className,
      )}
    >
      <table className="w-full caption-bottom text-sm">
        <thead
          className={cn(
            'border-b border-border',
            stickyHeader ? 'sticky top-0 z-10 bg-card/95 backdrop-blur-xs' : 'bg-muted/50',
          )}
        >
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const content = header.isPlaceholder
                  ? null
                  : flexRender(header.column.columnDef.header, header.getContext());
                const sortable =
                  !header.isPlaceholder && sorting?.columnIds.includes(header.column.id) === true;
                const active =
                  sortable && sorting.current.id === header.column.id
                    ? sorting.current.direction
                    : null;
                return (
                  <th
                    aria-sort={
                      active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : undefined
                    }
                    key={header.id}
                    className={cn(
                      'whitespace-nowrap text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground',
                      inCard ? 'px-3' : 'px-4',
                      dense ? 'h-9' : 'h-10',
                      edge,
                      columnClassNames?.[header.column.id],
                    )}
                  >
                    {sortable ? (
                      <SortButton active={active} onClick={() => sorting.onSort(header.column.id)}>
                        {content}
                      </SortButton>
                    ) : (
                      content
                    )}
                  </th>
                );
              })}
              {showChevron ? <td aria-hidden="true" className="w-px pr-6" /> : null}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {loading ? (
            Array.from({ length: skeletonRows }, (_, index) => (
              <tr data-skeleton-row="" key={index}>
                {table.getVisibleLeafColumns().map((column) => (
                  <td
                    className={cn(
                      'align-middle',
                      cellPadding,
                      rowHeight,
                      edge,
                      columnClassNames?.[column.id],
                    )}
                    key={column.id}
                  >
                    <Skeleton
                      className={cn(
                        'inline-block h-5 w-24 align-middle',
                        skeletonClassNames?.[column.id],
                      )}
                    />
                  </td>
                ))}
                {showChevron ? <td aria-hidden="true" className="w-px pr-6" /> : null}
              </tr>
            ))
          ) : table.getRowModel().rows.length > 0 ? (
            table.getRowModel().rows.map((row) => {
              const clickable =
                Boolean(onRowClick) && (isRowClickable ? isRowClickable(row.original) : true);
              return (
                <tr
                  key={row.id}
                  className={cn(
                    clickable
                      ? 'group cursor-pointer transition-colors duration-100 hover:bg-muted/45 active:bg-muted/75 motion-reduce:transition-none'
                      : 'hover:bg-muted/30',
                  )}
                  onClick={
                    clickable
                      ? (event) => {
                          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                            return;
                          }
                          const target = event.target;
                          if (target instanceof Element && target.closest(INTERACTIVE_SELECTOR)) {
                            return;
                          }
                          if (window.getSelection()?.toString()) {
                            return;
                          }
                          onRowClick?.(row.original);
                        }
                      : undefined
                  }
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={cn(
                        'align-middle text-foreground',
                        cellPadding,
                        rowHeight,
                        edge,
                        columnClassNames?.[cell.column.id],
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                  {showChevron ? (
                    <td aria-hidden="true" className="w-px pr-6 align-middle">
                      {clickable ? (
                        <ChevronRight className="size-4 text-muted-foreground transition-transform duration-100 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none" />
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              );
            })
          ) : (
            <tr>
              <td className="h-24 text-center text-muted-foreground" colSpan={columnCount}>
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
