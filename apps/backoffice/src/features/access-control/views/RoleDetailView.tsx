import {
  ApiError,
  canOpenAccessControl,
  sessionHoldsRole,
  useAddPermissions,
  useDeleteRole,
  useRbacVocabulary,
  useRemovePermission,
  useRenameRole,
  useRole,
  useRoleCashierPointsOfSale,
  useRolePeople,
  useRoles,
  useSession,
  type RoleWithPermissionsResponse,
} from '@sudosos/api';
import {
  Alert,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { BackofficeNotFoundContent } from '../../../layouts/BackofficeNotFound';
import {
  DetailPage,
  DetailPageFailed,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import { createFeatureRouteApi } from '../../../route-trees';
import { AddPermissionDialog } from '../components/AddPermissionDialog';
import { ChangeStatus, type RoleChangeStatus } from '../components/ChangeStatus';
import { DeleteRoleDialog } from '../components/DeleteRoleDialog';
import { RemovePermissionDialog } from '../components/RemovePermissionDialog';
import { RenameRoleDialog } from '../components/RenameRoleDialog';
import { RoleKindBadge } from '../components/RoleKindBadge';
import { RolePeopleSkeleton } from '../components/RolePeopleTab';
import { RolePermissionsSkeleton, RolePermissionsTab } from '../components/RolePermissionsTab';
import { permissionRows, type PermissionRow } from '../hooks/permission-rows.pure';
import { addPermissionError, roleChangeError, roleSaveError } from '../hooks/role-form.pure';
import { useJoinNames } from '../hooks/useRoleText';
import {
  isRoleDetailTab,
  parseRoleDetailSearch,
  parseRoleIdParam,
  toRoleDetailSearchParams,
  type RoleDetailSearch,
  type RoleDetailTab,
} from '../hooks/search.pure';
import { selfLockout, type RoleChange, type SelfLockout } from '../hooks/self-lockout.pure';
import { permissionChoices } from '../hooks/vocabulary.pure';
import type { AccessControlRouter } from '../routes';
import { RolePeoplePanel } from './RolePeoplePanel';

const roleDetailRoute = createFeatureRouteApi<AccessControlRouter>()(
  '/authenticated/access-control/roles/$roleId',
);

export type RoleDetailState = 'loading' | 'failed' | 'not-found' | 'ready';

export interface RoleDetailFrameProps {
  state: RoleDetailState;
  role?: RoleWithPermissionsResponse;
  activeTab?: RoleDetailTab;
  status?: RoleChangeStatus | null;
  cashierPointsOfSale?: readonly string[];
  canRename?: boolean;
  canDelete?: boolean;
  canAddPermission?: boolean;
  canRemovePermission?: boolean;
  people?: ReactNode;
  onTabChange?: (tab: RoleDetailTab) => void;
  onRetry?: () => void;
  onOpenRename?: () => void;
  onOpenDelete?: () => void;
  onAddPermission?: () => void;
  onRemovePermission?: (permission: PermissionRow) => void;
}

function RoleDetailTabsList() {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (
    <TabsList>
      <TabsTrigger value="permissions">{t('detail.tabs.permissions')}</TabsTrigger>
      <TabsTrigger value="people">{t('detail.tabs.people')}</TabsTrigger>
    </TabsList>
  );
}

function RoleDetailSkeleton({
  activeTab,
  canRemovePermission,
}: {
  activeTab: RoleDetailTab;
  canRemovePermission: boolean;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (
    <div className="flex flex-col gap-4" data-testid="role-detail-skeleton">
      {activeTab === 'permissions' ? (
        <p className="sr-only" role="status">
          {t('loading')}
        </p>
      ) : null}
      <Tabs data-testid="role-detail-tabs" value={activeTab} variant="underline">
        <RoleDetailTabsList />
        <TabsContent className="mt-3" value="permissions">
          <RolePermissionsSkeleton withRemove={canRemovePermission} />
        </TabsContent>
        <TabsContent className="mt-3" value="people">
          <RolePeopleSkeleton />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function RoleDetailFrame({
  state,
  role,
  activeTab = 'permissions',
  status = null,
  cashierPointsOfSale = [],
  canRename = false,
  canDelete = false,
  canAddPermission = false,
  canRemovePermission = false,
  people = null,
  onTabChange,
  onRetry,
  onOpenRename,
  onOpenDelete,
  onAddPermission,
  onRemovePermission,
}: RoleDetailFrameProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const joinNames = useJoinNames();
  const fallbackCrumb: BreadcrumbCrumb = { label: t('title'), to: '/access-control' };

  if (state === 'not-found') return <BackofficeNotFoundContent />;

  if (state === 'loading') {
    return (
      <DetailPage
        badge={<Skeleton className="h-6 w-16 rounded-full" />}
        breadcrumb={<BackofficeBreadcrumb fallback={fallbackCrumb} isLoading />}
        busy
        data-testid="role-detail-root"
        title={<DetailTitleSkeleton label={t('title')} />}
      >
        <RoleDetailSkeleton activeTab={activeTab} canRemovePermission={canRemovePermission} />
      </DetailPage>
    );
  }

  if (state === 'failed' || !role) {
    return (
      <DetailPageFailed
        breadcrumb={<BackofficeBreadcrumb fallback={fallbackCrumb} />}
        data-testid="role-detail-failed"
        message={t('loadError')}
        onRetry={onRetry}
        title={t('title')}
      />
    );
  }

  const actions: readonly DetailAction[] = [
    ...(canRename && !role.systemDefault
      ? [
          {
            id: 'rename',
            label: t('actions.rename'),
            icon: Pencil,
            tone: 'other' as const,
            onSelect: () => onOpenRename?.(),
          },
        ]
      : []),
    ...(canDelete && !role.systemDefault
      ? [
          {
            id: 'delete',
            label: t('actions.delete'),
            icon: Trash2,
            tone: 'destructive' as const,
            onSelect: () => onOpenDelete?.(),
          },
        ]
      : []),
  ];

  return (
    <DetailPage
      actions={actions}
      badge={<RoleKindBadge systemDefault={role.systemDefault} />}
      breadcrumb={<BackofficeBreadcrumb current={role.name} fallback={fallbackCrumb} />}
      data-testid="role-detail-root"
      title={role.name}
    >
      <div className="flex flex-col gap-4" data-testid="role-detail-ready">
        {role.ldapGroup ? (
          <Alert role="note" variant="info">
            {t('detail.ldapNotice', { name: role.ldapGroup })}
          </Alert>
        ) : null}

        {cashierPointsOfSale.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('detail.cashierLine', { pointsOfSale: joinNames(cashierPointsOfSale) })}
          </p>
        ) : null}

        <ChangeStatus status={status} />

        <Tabs
          data-testid="role-detail-tabs"
          onValueChange={(value) => {
            if (isRoleDetailTab(value)) onTabChange?.(value);
          }}
          value={activeTab}
          variant="underline"
        >
          <RoleDetailTabsList />
          <TabsContent className="mt-3 grid gap-4" value="permissions">
            <RolePermissionsTab
              canAdd={canAddPermission && !role.systemDefault}
              canRemove={canRemovePermission && !role.systemDefault}
              onAdd={() => onAddPermission?.()}
              onRemove={(permission) => onRemovePermission?.(permission)}
              role={role}
            />
            {role.systemDefault ? (
              <Alert role="note" variant="info">
                {t('detail.systemNotice')}
              </Alert>
            ) : null}
          </TabsContent>
          <TabsContent className="mt-3" value="people">
            {people}
          </TabsContent>
        </Tabs>
      </div>
    </DetailPage>
  );
}

interface PendingRemoval {
  permission: PermissionRow;
  lockout: SelfLockout | null;
}

export function RoleDetailView() {
  const session = useSession();
  const { can } = session;
  const navigate = useNavigate();
  const params = roleDetailRoute.useParams();
  const search = parseRoleDetailSearch(roleDetailRoute.useSearch());
  const roleId = parseRoleIdParam(params.roleId);
  const allowed = canOpenAccessControl(can) && roleId !== null;

  const [dialog, setDialog] = useState<'rename' | 'delete' | 'add-permission' | null>(null);
  const [removal, setRemoval] = useState<PendingRemoval | null>(null);
  const [deleteLockout, setDeleteLockout] = useState<SelfLockout | null>(null);
  const [lastChange, setLastChange] = useState<{ roleId: number; status: RoleChangeStatus } | null>(
    null,
  );
  const status = lastChange && lastChange.roleId === roleId ? lastChange.status : null;

  const roleQuery = useRole(roleId ?? 0, { enabled: allowed });
  const role = roleQuery.data;
  const isCustom = role !== undefined && !role.systemDefault;
  const canRename = isCustom && can('update', 'all', 'Role', '*');
  const canDelete = isCustom && can('delete', 'all', 'Role', '*');
  const canAddPermission = isCustom && can('create', 'all', 'Permission', '*');
  const canRemovePermission = !role?.systemDefault && can('delete', 'all', 'Permission', '*');
  const rolesQuery = useRoles({ enabled: allowed && canRename });
  const peopleQuery = useRolePeople(roleId ?? 0, 1, {
    enabled: allowed && canDelete && dialog === 'delete',
  });
  const cashierQuery = useRoleCashierPointsOfSale(roleId ?? 0, {
    enabled: allowed && can('get', 'all', 'PointOfSale', '*'),
  });
  const cashierPointsOfSale = (cashierQuery.data ?? []).map((pointOfSale) => pointOfSale.name);
  const vocabularyQuery = useRbacVocabulary({
    enabled: allowed && canAddPermission && dialog === 'add-permission',
  });

  const renameRole = useRenameRole();
  const deleteRole = useDeleteRole();
  const addPermissions = useAddPermissions();
  const removePermission = useRemovePermission();

  const isNotFound = roleQuery.error instanceof ApiError && roleQuery.error.status === 404;
  if (!allowed || isNotFound) return <RoleDetailFrame state="not-found" />;

  const rows = role ? permissionRows(role.permissions) : [];
  const state: RoleDetailState = role ? 'ready' : roleQuery.isError ? 'failed' : 'loading';

  function refetchAfterConflict(error: unknown) {
    if (roleChangeError(error) === 'changed-concurrently') void roleQuery.refetch();
  }

  function lockoutFor(change: RoleChange): SelfLockout | null {
    if (!role) return null;
    return selfLockout({
      sessionPermissions: session.permissions,
      rolePermissions: rows,
      sessionHoldsRole: sessionHoldsRole(session.token, role.id),
      change,
    });
  }

  function handleRename(name: string) {
    if (!role || renameRole.isPending) return;
    const { id } = role;
    renameRole.mutate(
      { roleId: id, name },
      {
        onSuccess: () => setDialog(null),
        onError: refetchAfterConflict,
      },
    );
  }

  function handleDelete() {
    if (!role || deleteRole.isPending) return;
    const { id } = role;
    deleteRole.mutate(
      { roleId: id },
      {
        onSuccess: () => {
          setDialog(null);
          void navigate({ to: '/access-control' });
        },
        onError: refetchAfterConflict,
      },
    );
  }

  function handleAddPermission(permission: PermissionRow) {
    if (!role || addPermissions.isPending) return;
    const { id } = role;
    addPermissions.mutate(
      { roleId: id, permissions: [permission] },
      {
        onSuccess: () => {
          setDialog(null);
          setLastChange({ roleId: id, status: { kind: 'permission-changed' } });
        },
        onError: (error) => {
          const kind = addPermissionError(error);
          if (kind === 'changed-concurrently' || kind === 'duplicate-permission') {
            void roleQuery.refetch();
          }
        },
      },
    );
  }

  function handleRemovePermission() {
    if (!role || !removal || removePermission.isPending) return;
    const { id } = role;
    const { entity, action, relation } = removal.permission;
    removePermission.mutate(
      { roleId: id, entity, action, relation },
      {
        onSuccess: () => {
          setRemoval(null);
          setLastChange({ roleId: id, status: { kind: 'permission-changed' } });
        },
        onError: refetchAfterConflict,
      },
    );
  }

  function updateSearch(patch: Partial<RoleDetailSearch>) {
    if (roleId === null) return;
    void navigate({
      to: '/access-control/roles/$roleId',
      params: { roleId: String(roleId) },
      search: toRoleDetailSearchParams({ ...search, ...patch }),
      replace: true,
      resetScroll: false,
    });
  }

  return (
    <>
      <RoleDetailFrame
        activeTab={search.tab}
        canAddPermission={canAddPermission}
        canDelete={canDelete}
        canRemovePermission={canRemovePermission}
        canRename={canRename}
        cashierPointsOfSale={cashierPointsOfSale}
        onAddPermission={() => {
          addPermissions.reset();
          setDialog('add-permission');
        }}
        onOpenDelete={() => {
          deleteRole.reset();
          setDeleteLockout(lockoutFor({ kind: 'delete' }));
          setDialog('delete');
        }}
        onOpenRename={() => {
          renameRole.reset();
          setDialog('rename');
        }}
        onRemovePermission={(permission) => {
          removePermission.reset();
          setRemoval({
            permission,
            lockout: lockoutFor({ kind: 'remove-permission', permission }),
          });
        }}
        onRetry={() => void roleQuery.refetch()}
        onTabChange={(tab) => updateSearch({ tab, page: 1 })}
        people={
          role ? (
            <RolePeoplePanel
              key={role.id}
              onPageChange={(page) => updateSearch({ page })}
              onStatus={(change) => setLastChange({ roleId: role.id, status: change })}
              page={search.page}
              role={role}
              usedByCashiers={cashierPointsOfSale.length > 0}
            />
          ) : null
        }
        role={role}
        state={state}
        status={status}
      />

      {role && canRename ? (
        <RenameRoleDialog
          error={renameRole.error ? roleSaveError(renameRole.error) : null}
          existingRoles={rolesQuery.data ?? []}
          onOpenChange={(open) => setDialog(open ? 'rename' : null)}
          onSubmit={handleRename}
          open={dialog === 'rename'}
          pending={renameRole.isPending}
          role={role}
        />
      ) : null}

      {role && canDelete ? (
        <DeleteRoleDialog
          cashierPointsOfSale={cashierPointsOfSale}
          error={deleteRole.error ? roleChangeError(deleteRole.error) : null}
          lockout={deleteLockout}
          onConfirm={handleDelete}
          onOpenChange={(open) => setDialog(open ? 'delete' : null)}
          open={dialog === 'delete'}
          peopleCount={peopleQuery.data?._pagination.count ?? null}
          pending={deleteRole.isPending}
          permissionCount={rows.length}
          roleName={role.name}
        />
      ) : null}

      {role && canAddPermission ? (
        <AddPermissionDialog
          choices={permissionChoices(vocabularyQuery.data ?? [], can)}
          error={addPermissions.error ? addPermissionError(addPermissions.error) : null}
          existing={rows}
          onOpenChange={(open) => setDialog(open ? 'add-permission' : null)}
          onRetry={() => void vocabularyQuery.refetch()}
          onSubmit={handleAddPermission}
          open={dialog === 'add-permission'}
          pending={addPermissions.isPending}
          state={vocabularyQuery.data ? 'ready' : vocabularyQuery.isError ? 'error' : 'loading'}
        />
      ) : null}

      {role && canRemovePermission ? (
        <RemovePermissionDialog
          error={removePermission.error ? roleChangeError(removePermission.error) : null}
          lockout={removal?.lockout ?? null}
          onCancel={() => setRemoval(null)}
          onConfirm={handleRemovePermission}
          pending={removePermission.isPending}
          permission={removal?.permission ?? null}
          roleName={role.name}
        />
      ) : null}
    </>
  );
}
