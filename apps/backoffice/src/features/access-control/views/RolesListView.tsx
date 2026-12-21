import { canOpenAccessControl, useRoles, useSession, type RoleResponse } from '@sudosos/api';
import { Card, CardContent, Input, Label, PageHeader } from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeNotFoundContent } from '../../../layouts/BackofficeNotFound';
import { createFeatureRouteApi } from '../../../route-trees';
import { RolesTable, type RolesTableState } from '../components/RolesTable';
import { filterRoles, parseRolesListSearch, toRolesListSearchParams } from '../hooks/search.pure';
import type { AccessControlRouter } from '../routes';

const rolesListRoute = createFeatureRouteApi<AccessControlRouter>()(
  '/authenticated/access-control',
);

export interface RolesListContentProps {
  state: RolesTableState;
  roles: readonly RoleResponse[];
  query: string;
  onQueryChange: (query: string) => void;
  onSelectRole: (roleId: number) => void;
  onRetry: () => void;
}

export function RolesListContent({
  state,
  roles,
  query,
  onQueryChange,
  onSelectRole,
  onRetry,
}: RolesListContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const id = useId();

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <PageHeader title={t('title')} />

      <Card data-testid="roles-filter-card">
        <CardContent className="flex flex-col gap-1.5 p-4">
          <Label htmlFor={`${id}-filter`}>{t('list.filterLabel')}</Label>
          <div className="relative max-w-md">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="pl-9"
              id={`${id}-filter`}
              onChange={(event) => onQueryChange(event.target.value)}
              type="search"
              value={query}
            />
          </div>
        </CardContent>
      </Card>

      <RolesTable
        onRetry={onRetry}
        onSelectRole={onSelectRole}
        roles={filterRoles(roles, query)}
        state={state}
      />
    </div>
  );
}

export function RolesListView() {
  const { can } = useSession();
  const navigate = useNavigate();
  const search = parseRolesListSearch(rolesListRoute.useSearch());
  const allowed = canOpenAccessControl(can);
  const rolesQuery = useRoles({ enabled: allowed });

  if (!allowed) return <BackofficeNotFoundContent />;

  const roles = rolesQuery.data ?? [];
  const state: RolesTableState = rolesQuery.data
    ? 'loaded'
    : rolesQuery.isError
      ? 'error'
      : 'loading';

  function openRole(roleId: number) {
    void navigate({ to: '/access-control/roles/$roleId', params: { roleId: String(roleId) } });
  }

  return (
    <RolesListContent
      onQueryChange={(q) =>
        void navigate({
          to: '/access-control',
          search: toRolesListSearchParams({ q }),
          replace: true,
        })
      }
      onRetry={() => void rolesQuery.refetch()}
      onSelectRole={openRole}
      query={search.q}
      roles={roles}
      state={state}
    />
  );
}
