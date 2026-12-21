import {
  ApiError,
  canOpenAccessControl,
  useRole,
  useRoleCashierPointsOfSale,
  useSession,
  type RoleWithPermissionsResponse,
} from '@sudosos/api';
import {
  Alert,
  Button,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BackofficeNotFoundContent } from '../../../layouts/BackofficeNotFound';
import { createFeatureRouteApi } from '../../../route-trees';
import { RoleKindBadge } from '../components/RoleKindBadge';
import { RolePermissionsSkeleton, RolePermissionsTab } from '../components/RolePermissionsTab';
import { useJoinNames } from '../hooks/useRoleText';
import {
  isRoleDetailTab,
  parseRoleDetailSearch,
  parseRoleIdParam,
  toRoleDetailSearchParams,
  type RoleDetailSearch,
  type RoleDetailTab,
} from '../hooks/search.pure';
import type { AccessControlRouter } from '../routes';

const roleDetailRoute = createFeatureRouteApi<AccessControlRouter>()(
  '/authenticated/access-control/roles/$roleId',
);

export type RoleDetailState = 'loading' | 'failed' | 'not-found' | 'ready';

export interface RoleDetailFrameProps {
  state: RoleDetailState;
  role?: RoleWithPermissionsResponse;
  activeTab?: RoleDetailTab;
  cashierPointsOfSale?: readonly string[];
  onTabChange?: (tab: RoleDetailTab) => void;
  onRetry?: () => void;
}

function RoleDetailSkeleton() {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="role-detail-skeleton">
      <p className="sr-only" role="status">
        {t('loading')}
      </p>
      <header
        className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1.5"
        data-testid="role-detail-header"
      >
        <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
          <span className="sr-only">{t('title')}</span>
          <Skeleton className="block h-[1lh] w-56" />
        </h1>
        <Skeleton className="h-6 w-16 rounded-full" />
      </header>
      <Tabs data-testid="role-detail-tabs" value="permissions" variant="underline">
        <TabsList>
          <TabsTrigger value="permissions">{t('detail.tabs.permissions')}</TabsTrigger>
        </TabsList>
        <TabsContent className="mt-3" value="permissions">
          <RolePermissionsSkeleton />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function RoleDetailFrame({
  state,
  role,
  activeTab = 'permissions',
  cashierPointsOfSale = [],
  onTabChange,
  onRetry,
}: RoleDetailFrameProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const joinNames = useJoinNames();

  if (state === 'not-found') return <BackofficeNotFoundContent />;

  const visibleTabs: readonly RoleDetailTab[] = ['permissions'];
  const resolvedTab: RoleDetailTab = visibleTabs.includes(activeTab) ? activeTab : 'permissions';

  return (
    <div className="flex flex-col gap-3" data-testid="role-detail-root">
      <div>
        <Button asChild className="group -ml-2" size="sm" variant="ghost">
          <Link to="/access-control">
            <ArrowLeft
              aria-hidden="true"
              className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none"
            />
            {t('actions.backToList')}
          </Link>
        </Button>
      </div>

      {state === 'loading' ? (
        <RoleDetailSkeleton />
      ) : state === 'failed' || !role ? (
        <div className="flex flex-col gap-4" data-testid="role-detail-failed">
          <PageHeader title={t('title')} />
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('loadError')}</span>
              {onRetry ? (
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('actions.retry')}
                </Button>
              ) : null}
            </div>
          </Alert>
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="role-detail-ready">
          <header
            className="flex min-h-10 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
            data-testid="role-detail-header"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
                {role.name}
              </h1>
              <RoleKindBadge systemDefault={role.systemDefault} />
            </div>
            {role.systemDefault ? (
              <Alert className="px-3 py-1.5 text-xs lg:max-w-xl" role="note" variant="info">
                {t('detail.systemNotice')}
              </Alert>
            ) : null}
          </header>

          {cashierPointsOfSale.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('detail.cashierLine', { pointsOfSale: joinNames(cashierPointsOfSale) })}
            </p>
          ) : null}

          <Tabs
            data-testid="role-detail-tabs"
            onValueChange={(value) => {
              if (isRoleDetailTab(value)) onTabChange?.(value);
            }}
            value={resolvedTab}
            variant="underline"
          >
            <TabsList>
              <TabsTrigger value="permissions">{t('detail.tabs.permissions')}</TabsTrigger>
            </TabsList>
            <TabsContent className="mt-3" value="permissions">
              <RolePermissionsTab role={role} />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}

export function RoleDetailView() {
  const { can } = useSession();
  const navigate = useNavigate();
  const params = roleDetailRoute.useParams();
  const search = parseRoleDetailSearch(roleDetailRoute.useSearch());
  const roleId = parseRoleIdParam(params.roleId);
  const allowed = canOpenAccessControl(can) && roleId !== null;

  const roleQuery = useRole(roleId ?? 0, { enabled: allowed });
  const role = roleQuery.data;
  const cashierQuery = useRoleCashierPointsOfSale(roleId ?? 0, {
    enabled: allowed && can('get', 'all', 'PointOfSale', '*'),
  });
  const cashierPointsOfSale = (cashierQuery.data ?? []).map((pointOfSale) => pointOfSale.name);

  const isNotFound = roleQuery.error instanceof ApiError && roleQuery.error.status === 404;
  if (!allowed || isNotFound) return <RoleDetailFrame state="not-found" />;

  const state: RoleDetailState = role ? 'ready' : roleQuery.isError ? 'failed' : 'loading';

  function updateSearch(patch: Partial<RoleDetailSearch>) {
    if (roleId === null) return;
    void navigate({
      to: '/access-control/roles/$roleId',
      params: { roleId: String(roleId) },
      search: toRoleDetailSearchParams({ ...search, ...patch }),
      replace: true,
    });
  }

  return (
    <RoleDetailFrame
      activeTab={search.tab}
      cashierPointsOfSale={cashierPointsOfSale}
      onRetry={() => void roleQuery.refetch()}
      onTabChange={(tab) => updateSearch({ tab, page: 1 })}
      role={role}
      state={state}
    />
  );
}
