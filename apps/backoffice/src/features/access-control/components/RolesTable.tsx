import type { RoleResponse } from '@sudosos/api';
import type { ColumnDef } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { ROW_LINK_CLASS, TableCard, type TableCardState } from '../../../lib/TableCard';
import { RoleKindBadge } from './RoleKindBadge';

export type RolesTableState = TableCardState;

export interface RolesTableProps {
  state: RolesTableState;
  roles: RoleResponse[];
  query: string;
  onSelectRole: (roleId: number) => void;
  onClearQuery: () => void;
  onRetry: () => void;
}

const SKELETON_ROWS = 8;

export function RolesTable({
  state,
  roles,
  query,
  onSelectRole,
  onClearQuery,
  onRetry,
}: RolesTableProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const hasQuery = query.trim() !== '';

  const columns: ColumnDef<RoleResponse>[] = [
    {
      id: 'name',
      header: t('list.columns.name'),
      cell: ({ row }) => (
        <Link
          className={ROW_LINK_CLASS}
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
      cell: ({ row }) => <RoleKindBadge systemDefault={row.original.systemDefault} />,
    },
  ];

  return (
    <TableCard
      columns={columns}
      data-testid="roles-table-card"
      empty={{
        title: t(hasQuery ? 'list.noMatch' : 'list.empty'),
        action: hasQuery ? (
          <ClearFiltersButton onClick={onClearQuery}>
            {t('list.clearFilters')}
          </ClearFiltersButton>
        ) : undefined,
      }}
      errorMessage={t('loadError')}
      onRetry={onRetry}
      onRowClick={(role) => onSelectRole(role.id)}
      rows={roles}
      skeletonClassNames={{ name: 'w-36', kind: 'w-16 rounded-full' }}
      skeletonRows={SKELETON_ROWS}
      state={state}
    />
  );
}
