import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { cn } from '../lib/cn';

export type { ColumnDef };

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
}

const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, [role="button"]';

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
              {headerGroup.headers.map((header) => (
                <th
                  key={header.id}
                  className={cn(
                    'whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground',
                    dense ? 'h-9' : 'h-10',
                    columnClassNames?.[header.column.id],
                  )}
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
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
