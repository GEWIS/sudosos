import type { RoleResponse } from '@sudosos/api';
import { Alert, Button, Card, CardContent, DataTable, Skeleton, type ColumnDef } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RoleKindBadge } from './RoleKindBadge';

export type RolesTableState = 'loading' | 'error' | 'loaded';

export interface RolesTableProps {
  state: RolesTableState;
  roles: RoleResponse[];
  onSelectRole: (roleId: number) => void;
  onRetry: () => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export function RolesTable({ state, roles, onSelectRole, onRetry }: RolesTableProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });

  const columns: ColumnDef<RoleResponse>[] = [
    {
      id: 'name',
      header: t('list.columns.name'),
      cell: ({ row }) => (
        <Link
          className="font-medium text-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey ||
              event.button !== 0
            ) {
              return;
            }
            event.preventDefault();
            onSelectRole(row.original.id);
          }}
          params={{ roleId: String(row.original.id) }}
          to="/access-control/roles/$roleId"
        >
          {row.original.name}
        </Link>
      ),
    },
    {
      id: 'kind',
      header: t('list.columns.kind'),
      cell: ({ row }) => (
        <div className="flex items-center justify-between gap-2">
          <RoleKindBadge systemDefault={row.original.systemDefault} />
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/50 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
          />
        </div>
      ),
    },
  ];

  const skeletonColumns = [
    { key: 'name', label: t('list.columns.name'), width: 'w-36' },
    { key: 'kind', label: t('list.columns.kind'), width: 'w-16 rounded-full' },
  ];

  return (
    <Card
      className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
      data-testid="roles-table-card"
    >
      <CardContent className="flex flex-col p-0 lg:min-h-0 lg:flex-1">
        <div className="min-h-0 overflow-auto lg:flex-1">
          {state === 'loading' ? (
            <div aria-busy="true" data-testid="roles-loading-table">
              <p className="sr-only" role="status">
                {t('loading')}
              </p>
              <table className="w-full caption-bottom text-sm">
                <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                  <tr>
                    {skeletonColumns.map((column) => (
                      <th
                        className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground"
                        key={column.key}
                      >
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody aria-hidden="true" className="divide-y divide-border bg-card">
                  {SKELETON_ROWS.map((rowIndex) => (
                    <tr key={rowIndex}>
                      {skeletonColumns.map((column) => (
                        <td className="px-4 py-2.5 align-middle" key={column.key}>
                          <Skeleton className={`h-6 ${column.width}`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : state === 'error' ? (
            <div
              className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6"
              data-testid="roles-error-state"
            >
              <Alert className="w-full" variant="destructive">
                {t('loadError')}
              </Alert>
              <Button onClick={onRetry} type="button" variant="outline">
                {t('actions.retry')}
              </Button>
            </div>
          ) : (
            <DataTable
              className="overflow-visible rounded-none border-0"
              columns={columns}
              data={roles}
              dense
              emptyMessage={t('list.noMatch')}
              onRowClick={(role) => onSelectRole(role.id)}
              stickyHeader
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
