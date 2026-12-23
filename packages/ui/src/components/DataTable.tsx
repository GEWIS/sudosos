import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type CellContext,
  type ColumnDef,
  type HeaderContext,
} from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '../lib/cn';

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
  emptyMessage?: string;
  className?: string;
  dense?: boolean;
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
  dense = false,
  stickyHeader = false,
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

  return (
    <div className={cn('w-full overflow-x-auto rounded-md border border-border', className)}>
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
                      'whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground',
                      dense ? 'h-9' : 'h-10',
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
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {table.getRowModel().rows.length > 0 ? (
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
                        dense ? 'px-4 py-2.5' : 'p-4',
                        columnClassNames?.[cell.column.id],
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              );
            })
          ) : (
            <tr>
              <td className="h-24 text-center text-muted-foreground" colSpan={columns.length}>
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
