import {
  ApiError,
  useSession,
  useUser,
  useUserBalance,
  type UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import {
  crumbKey,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import { OrganMembersTab } from '../components/OrganMembersTab';
import { canAccessUserAccessTab, UserAccessTab } from '../components/UserAccessTab';
import { UserBalanceCard } from '../components/UserBalanceCard';
import { UserInvoicingTab } from '../components/UserInvoicingTab';
import { UserLedgerTab } from '../components/UserLedgerTab';
import { UserOverviewTab } from '../components/UserOverviewTab';
import { WaiveFinesDialog } from '../components/WaiveFinesDialog';
import {
  formatUserFullName,
  isDirectoryType,
  parseUserDetailSearch,
  resolveUserRelation,
  toUserDetailSearchParams,
  type EditableUserFormValues,
  type UserDetailSearch,
  type UserDetailTab,
} from '../hooks/users.pure';

function parseUserIdParam(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) return raw;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1) return parsed;
  }
  return null;
}

function isApiErrorWithStatus(error: unknown, status: number): boolean {
  return error instanceof ApiError && error.status === status;
}

function syncMessageKey(type: string): string | null {
  if (type === 'MEMBER') return 'users.detail.syncMember';
  if (type === 'ORGAN') return 'users.detail.syncOrgan';
  if (type === 'INTEGRATION') return 'users.detail.syncIntegration';
  return null;
}

export interface UserDetailSkeletonProps {
  showBalance?: boolean;
}

export function UserDetailSkeleton({ showBalance = true }: UserDetailSkeletonProps) {
  const { t } = useTranslation();

  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="user-detail-skeleton">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
          <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
            <span className="sr-only">{t('users.title')}</span>
            <Skeleton className="block h-[1lh] w-56" />
          </h1>
          <div className="flex flex-wrap items-center gap-2" data-testid="user-detail-badges">
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
        </div>
      </header>
      <div className="flex flex-col" data-testid="user-detail-tabs">
        <div className="inline-flex w-full items-center gap-1 border-b border-border text-muted-foreground">
          <span className="-mb-px inline-flex items-center border-b-2 border-foreground px-3.5 py-2.5 text-sm font-medium text-foreground">
            {t('users.detail.tabs.overview')}
          </span>
          <span className="-mb-px inline-flex items-center border-b-2 border-transparent px-3.5 py-2.5 text-sm font-medium">
            <Skeleton className="h-4 w-14" />
          </span>
          <span className="-mb-px inline-flex items-center border-b-2 border-transparent px-3.5 py-2.5 text-sm font-medium">
            <Skeleton className="h-4 w-28" />
          </span>
        </div>
        <div
          className={
            showBalance
              ? 'mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start'
              : 'mt-3 flex flex-col gap-5'
          }
        >
          <div className="min-w-0" data-testid="user-detail-tab-panel">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>{t('users.overview.profileTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 pb-5 sm:grid-cols-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </CardContent>
            </Card>
          </div>
          {showBalance ? (
            <aside className="lg:sticky lg:top-20" data-testid="user-detail-balance">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('users.balance.title')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <p className="text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('users.balance.currentBalance')}
                      </p>
                      <div className="flex h-9 items-center">
                        <Skeleton className="h-8 w-28" />
                      </div>
                    </div>
                    <div className="flex min-h-5 items-center justify-between gap-4 text-sm leading-5">
                      <span className="text-muted-foreground">
                        {t('users.balance.lastTransaction')}
                      </span>
                      <Skeleton className="h-4 w-28" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface UserDetailFrameProps {
  state: 'loading' | 'notFound' | 'failed' | 'ready';
  user?: UserResponse;
  isSelf?: boolean;
  canReadBalance?: boolean;
  canReadLedger?: boolean;
  canShowAccessTab?: boolean;
  canShowInvoicingTab?: boolean;
  activeTab?: UserDetailTab;
  onTabChange?: (tab: UserDetailTab) => void;
  onRetry?: () => void;
  balanceSlot?: ReactNode;
  overviewSlot?: ReactNode;
  ledgerSlot?: ReactNode;
  membersSlot?: ReactNode;
  accessSlot?: ReactNode;
  invoicingSlot?: ReactNode;
}

export function UserDetailFrame({
  state,
  user,
  isSelf = false,
  canReadBalance = false,
  canReadLedger = false,
  canShowAccessTab = false,
  canShowInvoicingTab = false,
  activeTab = 'overview',
  onTabChange,
  onRetry,
  balanceSlot,
  overviewSlot,
  ledgerSlot,
  membersSlot,
  accessSlot,
  invoicingSlot,
}: UserDetailFrameProps) {
  const { t } = useTranslation();

  const visibleTabs: UserDetailTab[] = ['overview'];
  if (canReadLedger) visibleTabs.push('ledger');
  if (user?.type === 'ORGAN') visibleTabs.push('members');
  if (canShowAccessTab) visibleTabs.push('access');
  if (canShowInvoicingTab) visibleTabs.push('invoicing');
  const resolvedTab: UserDetailTab = visibleTabs.includes(activeTab) ? activeTab : 'overview';
  const showBalanceSidebar = canReadBalance && resolvedTab === 'overview';

  const typeLabel =
    user && isDirectoryType(user.type) ? t(`users.types.${user.type}`) : (user?.type ?? '');
  const isDeleted = Boolean(user?.deleted);
  const syncKey = user && !isDeleted ? syncMessageKey(user.type) : null;

  const fallbackCrumb: BreadcrumbCrumb = {
    label: t('users.actions.backToUsers'),
    to: '/users',
  };
  const currentCrumbKey = user
    ? crumbKey({ to: '/users/$userId', params: { userId: String(user.id) } })
    : undefined;

  return (
    <div className="flex flex-col gap-3" data-testid="user-detail-root">
      <BackofficeBreadcrumb
        current={user ? formatUserFullName(user) : undefined}
        currentKey={currentCrumbKey}
        fallback={fallbackCrumb}
        isLoading={state === 'loading'}
      />

      {state === 'loading' ? (
        <UserDetailSkeleton showBalance={canReadBalance && activeTab === 'overview'} />
      ) : state === 'notFound' ? (
        <div className="flex flex-col gap-4" data-testid="user-detail-not-found">
          <PageHeader title={t('users.detail.notFoundTitle')} />
          <EmptyState
            action={
              <Button asChild variant="outline">
                <Link to="/users">{t('users.actions.backToUsers')}</Link>
              </Button>
            }
            description={t('users.detail.notFoundBody')}
            title={t('users.detail.notFoundTitle')}
          />
        </div>
      ) : state === 'failed' ? (
        <div className="flex flex-col gap-4" data-testid="user-detail-failed">
          <PageHeader title={t('users.title')} />
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('users.detail.loadError')}</span>
              {onRetry ? (
                <Button onClick={onRetry} size="sm" variant="outline">
                  {t('users.actions.retry')}
                </Button>
              ) : null}
            </div>
          </Alert>
        </div>
      ) : user ? (
        <div className="flex flex-col gap-4" data-testid="user-detail-ready">
          <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
              <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
                {formatUserFullName(user)}
              </h1>

              <div className="flex flex-wrap items-center gap-2" data-testid="user-detail-badges">
                <Badge className="tracking-[0.01em]" variant="neutral">
                  {typeLabel}
                </Badge>
                {isDeleted ? (
                  <Badge className="tracking-[0.01em]" variant="destructive">
                    {t('users.status.deleted')}
                  </Badge>
                ) : (
                  <Badge
                    className="tracking-[0.01em]"
                    variant={user.active ? 'success' : 'neutral'}
                  >
                    {user.active ? t('users.status.active') : t('users.status.inactive')}
                  </Badge>
                )}
                {user.memberId != null ? (
                  <Badge className="font-mono tracking-[0.01em] tabular-nums" variant="outline">
                    {`m${user.memberId}`}
                  </Badge>
                ) : null}
                {user.acceptedToS === 'NOT_ACCEPTED' ? (
                  <Badge className="tracking-[0.01em]" variant="warning">
                    {t('users.status.tosPending')}
                  </Badge>
                ) : null}
              </div>
            </div>

            {isDeleted || syncKey || isSelf ? (
              <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                {isDeleted ? (
                  <Alert className="px-3 py-1.5 text-xs lg:max-w-lg" variant="info">
                    {t('users.detail.deletedNotice')}
                  </Alert>
                ) : syncKey ? (
                  <Alert className="px-3 py-1.5 text-xs lg:max-w-lg" variant="info">
                    {t(syncKey)}
                  </Alert>
                ) : null}
                {isSelf ? (
                  <Button asChild className="group shrink-0" size="sm" variant="link">
                    <a href="/profile">
                      {t('users.detail.ownAccountLink')}
                      <ExternalLink
                        aria-hidden="true"
                        className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:transform-none"
                      />
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </header>

          <Tabs
            data-testid="user-detail-tabs"
            onValueChange={(value) => {
              if (
                value === 'overview' ||
                value === 'ledger' ||
                value === 'members' ||
                value === 'access' ||
                value === 'invoicing'
              ) {
                onTabChange?.(value);
              }
            }}
            value={resolvedTab}
            variant="underline"
          >
            <TabsList>
              <TabsTrigger value="overview">{t('users.detail.tabs.overview')}</TabsTrigger>
              {canReadLedger ? (
                <TabsTrigger value="ledger">{t('users.detail.tabs.ledger')}</TabsTrigger>
              ) : null}
              {user.type === 'ORGAN' ? (
                <TabsTrigger value="members">{t('users.detail.tabs.members')}</TabsTrigger>
              ) : null}
              {canShowAccessTab ? (
                <TabsTrigger value="access">{t('users.detail.tabs.access')}</TabsTrigger>
              ) : null}
              {canShowInvoicingTab ? (
                <TabsTrigger value="invoicing">{t('users.detail.tabs.invoicing')}</TabsTrigger>
              ) : null}
            </TabsList>

            <div
              className={
                showBalanceSidebar
                  ? 'mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start'
                  : 'mt-3 flex flex-col gap-5'
              }
            >
              <div className="min-w-0">
                <TabsContent className="mt-0" data-testid="user-detail-tab-panel" value="overview">
                  {overviewSlot}
                </TabsContent>

                {canReadLedger ? (
                  <TabsContent className="mt-0" data-testid="user-detail-tab-panel" value="ledger">
                    {ledgerSlot}
                  </TabsContent>
                ) : null}

                {user.type === 'ORGAN' ? (
                  <TabsContent className="mt-0" data-testid="user-detail-tab-panel" value="members">
                    {membersSlot}
                  </TabsContent>
                ) : null}

                {canShowAccessTab ? (
                  <TabsContent className="mt-0" data-testid="user-detail-tab-panel" value="access">
                    {accessSlot}
                  </TabsContent>
                ) : null}

                {canShowInvoicingTab ? (
                  <TabsContent
                    className="mt-0"
                    data-testid="user-detail-tab-panel"
                    value="invoicing"
                  >
                    {invoicingSlot}
                  </TabsContent>
                ) : null}
              </div>

              {showBalanceSidebar ? (
                <aside className="lg:sticky lg:top-20" data-testid="user-detail-balance">
                  {balanceSlot}
                </aside>
              ) : null}
            </div>
          </Tabs>
        </div>
      ) : null}
    </div>
  );
}

export function UserDetailView() {
  const { t } = useTranslation();
  const params = useParams({ strict: false }) as Record<string, unknown>;
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  const session = useSession();
  const [waiveOpen, setWaiveOpen] = useState(false);

  const userId = parseUserIdParam(params.userId);
  const search = parseUserDetailSearch(rawSearch);
  const fallbackCrumb: BreadcrumbCrumb = {
    label: t('users.actions.backToUsers'),
    to: '/users',
  };
  const currentCrumbKey =
    userId !== null ? crumbKey({ to: '/users/$userId', params: { userId: String(userId) } }) : undefined;
  const currentTrail = useBackofficeBreadcrumbTrail(fallbackCrumb, currentCrumbKey);
  const { can } = session;

  const relation =
    userId === null ? 'all' : resolveUserRelation(userId, session.user?.id, session.organs);
  const isSelf = userId !== null && session.user?.id === userId;

  const canReadBalance = can('get', relation, 'Balance', '*');
  const canReadLedger =
    can('get', relation, 'Transaction', '*') && can('get', relation, 'Transfer', '*');
  const canWaive = can('delete', 'all', 'Fine', '*');
  const canSeeEmail = can('get', relation, 'User', 'email');
  const canUpdateField = (field: keyof EditableUserFormValues) =>
    can('update', relation, 'User', field);
  const canConvertType = can('update', relation, 'User', 'type');
  const canDelete = can('delete', relation, 'User', '*');
  const canReopen = can('delete', 'all', 'User', '*');

  const userQuery = useUser(userId ?? 0, userId !== null);
  const user = userQuery.data;
  const isDeleted = Boolean(user?.deleted);
  const effectiveCanWaive = canWaive && !isDeleted;
  const balanceQuery = useUserBalance(
    userId ?? 0,
    userId !== null && canReadBalance && Boolean(user),
  );

  const canShowAccessTab = user ? canAccessUserAccessTab(user, relation, can) : false;
  const canShowInvoicingTab = user?.type === 'INVOICE' && can('get', 'all', 'Invoice', '*');

  const isNotFound =
    userId === null || (userQuery.isError && isApiErrorWithStatus(userQuery.error, 404));
  const state = isNotFound
    ? 'notFound'
    : userQuery.isError
      ? 'failed'
      : user
        ? 'ready'
        : 'loading';

  function updateSearch(patch: Partial<UserDetailSearch>) {
    if (userId === null) return;
    const next: UserDetailSearch = { ...search, ...patch };
    void navigate({
      to: '/users/$userId',
      params: { userId: String(userId) },
      search: toUserDetailSearchParams(next),
      state: (prev) => prev,
      replace: true,
      resetScroll: false,
    });
  }

  return (
    <>
      <UserDetailFrame
        accessSlot={
          user && canShowAccessTab ? <UserAccessTab relation={relation} user={user} /> : null
        }
        activeTab={search.tab}
        balanceSlot={
          canReadBalance ? (
            <UserBalanceCard
              balance={balanceQuery.data}
              canWaive={effectiveCanWaive}
              isError={balanceQuery.isError}
              isPending={balanceQuery.isPending}
              onOpenWaive={() => setWaiveOpen(true)}
              onRetry={() => void balanceQuery.refetch()}
            />
          ) : null
        }
        canReadBalance={canReadBalance}
        canReadLedger={canReadLedger}
        canShowAccessTab={canShowAccessTab}
        canShowInvoicingTab={canShowInvoicingTab}
        invoicingSlot={user && canShowInvoicingTab ? <UserInvoicingTab user={user} /> : null}
        isSelf={isSelf}
        ledgerSlot={
          user && canReadLedger ? (
            <UserLedgerTab
              month={search.month}
              onChangeMonth={(month) => updateSearch({ month, lpage: 1 })}
              onChangePage={(lpage) => updateSearch({ lpage })}
              page={search.lpage}
              userId={user.id}
            />
          ) : null
        }
        membersSlot={
          user && user.type === 'ORGAN' ? (
            <OrganMembersTab
              canSeeEmail={canSeeEmail}
              memberLinkTrail={extendBreadcrumbTrail(currentTrail, {
                label: formatUserFullName(user),
                to: '/users/$userId',
                params: { userId: String(user.id) },
              })}
              onChangePage={(mpage) => updateSearch({ mpage })}
              organId={user.id}
              page={search.mpage}
            />
          ) : null
        }
        onRetry={() => void userQuery.refetch()}
        onTabChange={(tab) => updateSearch({ tab })}
        overviewSlot={
          user ? (
            <UserOverviewTab
              balance={balanceQuery.data}
              canConvertType={canConvertType && !isDeleted}
              canDelete={canDelete && !isDeleted}
              canReadBalance={canReadBalance}
              canReopen={canReopen && isDeleted && user.type !== 'POINT_OF_SALE'}
              canUpdateField={(field) => !isDeleted && canUpdateField(field)}
              isSelf={isSelf}
              onDeleted={() => {
                void navigate({ to: '/users' });
              }}
              onOutdated={() => void userQuery.refetch()}
              relation={relation}
              user={user}
            />
          ) : null
        }
        state={state}
        user={user}
      />

      {canReadBalance && user && balanceQuery.data ? (
        <WaiveFinesDialog
          balance={balanceQuery.data}
          canWaive={effectiveCanWaive}
          onOpenChange={setWaiveOpen}
          open={waiveOpen}
          userId={user.id}
        />
      ) : null}
    </>
  );
}
