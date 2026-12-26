import { canOpenAccessControl, useCreateRole, useRoles, useSession, type RoleResponse } from '@sudosos/api';
import { Button, Card, CardContent, Input, Label, PageHeader } from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeNotFoundContent } from '../../../layouts/BackofficeNotFound';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { createFeatureRouteApi } from '../../../route-trees';
import { CreateRoleDialog } from '../components/CreateRoleDialog';
import { RolesTable, type RolesTableState } from '../components/RolesTable';
import { roleSaveError } from '../hooks/role-form.pure';
import { filterRoles, parseRolesListSearch, toRolesListSearchParams } from '../hooks/search.pure';
import type { AccessControlRouter } from '../routes';

const rolesListRoute = createFeatureRouteApi<AccessControlRouter>()(
  '/authenticated/access-control',
);

export interface RolesListContentProps {
  state: RolesTableState;
  roles: readonly RoleResponse[];
  query: string;
  canCreate: boolean;
  onQueryChange: (query: string) => void;
  onOpenCreate: () => void;
  onSelectRole: (roleId: number) => void;
  onRetry: () => void;
}

export function RolesListContent({
  state,
  roles,
  query,
  canCreate,
  onQueryChange,
  onOpenCreate,
  onSelectRole,
  onRetry,
}: RolesListContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const id = useId();
  const hasQuery = query.trim() !== '';

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader
        actions={
          canCreate ? (
            <Button onClick={onOpenCreate} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('actions.newRole')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('title')}
      />

      <Card className="shrink-0" data-testid="roles-filter-card">
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex w-full flex-col gap-1.5 sm:max-w-md">
              <Label htmlFor={`${id}-filter`}>{t('list.filterLabel')}</Label>
              <div className="relative">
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
            </div>

            <div className="flex h-10 items-center justify-end">
              <ClearFiltersButton
                disabled={!hasQuery}
                onClick={() => onQueryChange('')}
              >
                {t('list.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <RolesTable
        onClearQuery={() => onQueryChange('')}
        onRetry={onRetry}
        onSelectRole={onSelectRole}
        query={query}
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
  const canCreate = can('create', 'all', 'Role', '*');
  const rolesQuery = useRoles({ enabled: allowed });
  const createRole = useCreateRole();
  const [createOpen, setCreateOpen] = useState(false);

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

  function handleCreate(name: string) {
    if (createRole.isPending) return;
    createRole.mutate(
      { name },
      {
        onSuccess: (role) => {
          setCreateOpen(false);
          openRole(role.id);
        },
      },
    );
  }

  return (
    <>
      <RolesListContent
        canCreate={canCreate}
        onOpenCreate={() => {
          createRole.reset();
          setCreateOpen(true);
        }}
        onQueryChange={(q) =>
          void navigate({
            to: '/access-control',
            search: toRolesListSearchParams({ q }),
            replace: true,
            resetScroll: false,
          })
        }
        onRetry={() => void rolesQuery.refetch()}
        onSelectRole={openRole}
        query={search.q}
        roles={roles}
        state={state}
      />
      {canCreate ? (
        <CreateRoleDialog
          error={createRole.error ? roleSaveError(createRole.error) : null}
          existingRoles={roles}
          onOpenChange={setCreateOpen}
          onSubmit={handleCreate}
          open={createOpen}
          pending={createRole.isPending}
        />
      ) : null}
    </>
  );
}
