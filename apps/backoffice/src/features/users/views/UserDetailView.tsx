import {
  ApiError,
  useDeleteUser,
  usePatchUserType,
  useReopenUser,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ArrowLeftRight, ExternalLink, RotateCcw, Trash2 } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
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
import {
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import { getApiErrorCode } from '../../../lib/api-error.pure';
import { OrganMembersTab } from '../components/OrganMembersTab';
import { ReopenAccountDialog } from '../components/ReopenAccountDialog';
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
  reopenProblem,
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
  );
}

export interface UserDetailFrameProps {
  state: 'loading' | 'notFound' | 'failed' | 'ready';
  user?: UserResponse;
  canReadBalance?: boolean;
  canReadLedger?: boolean;
  canShowAccessTab?: boolean;
  canShowInvoicingTab?: boolean;
  activeTab?: UserDetailTab;
  onTabChange?: (tab: UserDetailTab) => void;
  onRetry?: () => void;
  actions?: readonly DetailAction[];
  notices?: ReactNode;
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
  canReadBalance = false,
  canReadLedger = false,
  canShowAccessTab = false,
  canShowInvoicingTab = false,
  activeTab = 'overview',
  onTabChange,
  onRetry,
  actions,
  notices,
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
  const breadcrumb = (
    <BackofficeBreadcrumb
      current={user ? formatUserFullName(user) : undefined}
      currentKey={currentCrumbKey}
      fallback={fallbackCrumb}
      isLoading={state === 'loading'}
    />
  );

  const badge = user ? (
    <div className="flex flex-wrap items-center gap-2" data-testid="user-detail-badges">
      <Badge className="tracking-[0.01em]" variant="neutral">
        {typeLabel}
      </Badge>
      {isDeleted ? (
        <Badge className="tracking-[0.01em]" variant="destructive">
          {t('users.status.deleted')}
        </Badge>
      ) : (
        <Badge className="tracking-[0.01em]" variant={user.active ? 'success' : 'neutral'}>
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
  ) : null;

  const noticesList: ReactNode[] = [];
  if (user && isDeleted) {
    noticesList.push(
      <Alert className="w-full" key="deleted" variant="info">
        {t('users.detail.deletedNotice')}
      </Alert>,
    );
  } else if (syncKey) {
    noticesList.push(
      <Alert className="w-full" key="sync" variant="info">
        {t(syncKey)}
      </Alert>,
    );
  }
  const headerAlerts =
    noticesList.length > 0 || notices ? (
      <div className="flex flex-col gap-2">
        {noticesList}
        {notices}
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-3" data-testid="user-detail-root">
      {state === 'loading' ? (
        <DetailPage
          actions={actions}
          badge={
            <div className="flex flex-wrap items-center gap-2" data-testid="user-detail-badges">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          }
          breadcrumb={breadcrumb}
          busy
          data-testid="user-detail-skeleton"
          title={<DetailTitleSkeleton label={t('users.title')} />}
        >
          <UserDetailSkeleton showBalance={canReadBalance && activeTab === 'overview'} />
        </DetailPage>
      ) : state === 'notFound' ? (
        <DetailPageUnavailable
          back={
            <Button asChild variant="outline">
              <Link to="/users">{t('users.actions.backToUsers')}</Link>
            </Button>
          }
          breadcrumb={breadcrumb}
          data-testid="user-detail-not-found"
          description={t('users.detail.notFoundBody')}
          title={t('users.detail.notFoundTitle')}
        />
      ) : state === 'failed' ? (
        <DetailPageFailed
          breadcrumb={breadcrumb}
          data-testid="user-detail-failed"
          message={t('users.detail.loadError')}
          onRetry={onRetry}
          title={t('users.title')}
        />
      ) : user ? (
        <DetailPage
          actions={actions}
          badge={badge}
          breadcrumb={breadcrumb}
          data-testid="user-detail-ready"
          title={formatUserFullName(user)}
        >
          {headerAlerts}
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
        </DetailPage>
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
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [convertedUserId, setConvertedUserId] = useState<number | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);
  const [reopenedUserId, setReopenedUserId] = useState<number | null>(null);
  const [leavingAfterDelete, setLeavingAfterDelete] = useState(false);
  const reopenedNotice = useRef<HTMLDivElement>(null);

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

  const patchUserType = usePatchUserType(user?.id ?? 0);
  const deleteUser = useDeleteUser();
  const reopenUser = useReopenUser(user?.id ?? 0);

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

  const fullName = user ? formatUserFullName(user) : '';
  const isConvertibleType = user?.type === 'MEMBER' || user?.type === 'LOCAL_USER';
  const showConvertAction = Boolean(user) && canConvertType && !isDeleted && isConvertibleType;
  const convertButtonLabel =
    user?.type === 'MEMBER'
      ? t('users.overview.convertToLocal')
      : t('users.overview.convertToMember');
  const targetType: 'MEMBER' | 'LOCAL_USER' =
    user?.type === 'MEMBER' ? 'LOCAL_USER' : 'MEMBER';
  const convertConfirmBody =
    user?.type === 'MEMBER'
      ? t('users.overview.convertToLocalConfirm', { name: fullName })
      : t('users.overview.convertToMemberConfirm', { name: fullName });

  const hasEmail = Boolean(user?.email && user.email.trim().length > 0);
  const convertBlockReason =
    user === undefined
      ? null
      : !hasEmail
        ? t('users.overview.convertMissingEmail')
        : user.type === 'LOCAL_USER' && user.memberId == null
          ? t('users.overview.convertMissingMemberId')
          : null;

  const deleteBlockReason =
    user === undefined
      ? null
      : isSelf
        ? t('users.overview.deleteSelfBlocked')
        : !canReadBalance || balanceQuery.data === undefined
          ? t('users.overview.deleteBalanceUnknown')
          : balanceQuery.data.amount.amount !== 0
            ? t('users.overview.deleteNonZeroBlocked')
            : null;

  const showReopenAction =
    user !== undefined && canReopen && isDeleted && user.type !== 'POINT_OF_SALE';
  const showDeleteAction = user !== undefined && canDelete && !isDeleted;

  function handleConvertDialogChange(nextOpen: boolean) {
    if (!nextOpen) {
      patchUserType.reset();
    }
    setConvertDialogOpen(nextOpen);
  }

  async function handleConfirmConvert() {
    if (!user || patchUserType.isPending) return;
    try {
      await patchUserType.mutateAsync({
        path: { id: user.id },
        body: { userType: targetType },
      });
      setConvertedUserId(user.id);
      handleConvertDialogChange(false);
    } catch {
      return;
    }
  }

  function handleDeleteDialogChange(nextOpen: boolean) {
    if (!nextOpen) {
      deleteUser.reset();
    }
    setDeleteDialogOpen(nextOpen);
  }

  async function handleConfirmDelete() {
    if (!user || deleteUser.isPending) return;
    setLeavingAfterDelete(true);
    try {
      await deleteUser.mutateAsync({
        path: { id: user.id },
      });
      handleDeleteDialogChange(false);
      void navigate({ to: '/users' });
    } catch {
      setLeavingAfterDelete(false);
      return;
    }
  }

  function handleReopenDialogChange(nextOpen: boolean) {
    if (reopenUser.isPending) return;
    if (!nextOpen) reopenUser.reset();
    setReopenDialogOpen(nextOpen);
  }

  async function handleConfirmReopen() {
    if (!user || reopenUser.isPending) return;
    try {
      await reopenUser.mutateAsync({ path: { id: user.id } });
      setReopenedUserId(user.id);
      setReopenDialogOpen(false);
    } catch (error) {
      if (reopenProblem(error) === 'notDeleted') void userQuery.refetch();
    }
  }

  const actions: DetailAction[] = [];
  if (isSelf) {
    actions.push({
      id: 'ownProfile',
      label: t('users.detail.ownAccountLink'),
      icon: ExternalLink,
      tone: 'safe',
      href: '/profile',
    });
  }
  if (showConvertAction) {
    actions.push({
      id: 'convertType',
      label: convertButtonLabel,
      icon: ArrowLeftRight,
      tone: 'other',
      onSelect: () => {
        setConvertedUserId(null);
        setConvertDialogOpen(true);
      },
      disabled: patchUserType.isPending,
      blockedReason: convertBlockReason,
    });
  }
  if (showReopenAction) {
    actions.push({
      id: 'reopenAccount',
      label: t('users.actions.reopenAccount'),
      icon: RotateCcw,
      tone: 'primary',
      onSelect: () => handleReopenDialogChange(true),
    });
  }
  if (showDeleteAction) {
    actions.push({
      id: 'deleteAccount',
      label: t('users.actions.deleteAccount'),
      icon: Trash2,
      tone: 'destructive',
      onSelect: () => setDeleteDialogOpen(true),
      disabled: deleteUser.isPending,
      blockedReason: deleteBlockReason,
    });
  }

  const showReopenedNotice =
    user !== undefined && reopenedUserId === user.id && !user.deleted && !user.active;
  const convertSucceeded = user !== undefined && convertedUserId === user.id;
  const headerNotices =
    convertSucceeded || showReopenedNotice ? (
      <>
        {convertSucceeded ? (
          <Alert variant="success">{t('users.overview.convertSuccess')}</Alert>
        ) : null}
        {showReopenedNotice ? (
          <div className="rounded-xl" ref={reopenedNotice} tabIndex={-1}>
            <Alert variant="success">{t('users.reopen.success')}</Alert>
          </div>
        ) : null}
      </>
    ) : undefined;

  return (
    <>
      <UserDetailFrame
        accessSlot={
          user && canShowAccessTab ? <UserAccessTab relation={relation} user={user} /> : null
        }
        actions={actions}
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
        notices={headerNotices}
        onRetry={() => void userQuery.refetch()}
        onTabChange={(tab) => updateSearch({ tab })}
        overviewSlot={
          user ? (
            <UserOverviewTab
              canUpdateField={(field) => !isDeleted && canUpdateField(field)}
              suppressLeaveGuard={deleteUser.isPending || leavingAfterDelete}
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

      {showConvertAction ? (
        <Dialog
          onOpenChange={(next) => (patchUserType.isPending ? undefined : handleConvertDialogChange(next))}
          open={convertDialogOpen}
        >
          <DialogContent closeLabel={t('users.actions.close')}>
            <DialogHeader>
              <DialogTitle>{convertButtonLabel}</DialogTitle>
              <DialogDescription>{convertConfirmBody}</DialogDescription>
              <p className="text-sm text-muted-foreground">{t('users.overview.convertHint')}</p>
            </DialogHeader>
            {patchUserType.isError ? (
              <Alert variant="destructive">
                {getApiErrorCode(patchUserType.error) === 'EMAIL_ALREADY_IN_USE'
                  ? t('users.overview.emailInUseError')
                  : t('users.overview.convertError')}
              </Alert>
            ) : null}
            <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
              <Button
                disabled={patchUserType.isPending}
                onClick={() => handleConvertDialogChange(false)}
                variant="outline"
              >
                {t('users.actions.cancel')}
              </Button>
              <Button
                disabled={patchUserType.isPending}
                onClick={() => void handleConfirmConvert()}
              >
                {convertButtonLabel}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {user ? (
        <ReopenAccountDialog
          onCloseAutoFocus={(event) => {
            if (!reopenedNotice.current) return;
            event.preventDefault();
            reopenedNotice.current.focus();
          }}
          onConfirm={() => void handleConfirmReopen()}
          onOpenChange={handleReopenDialogChange}
          open={reopenDialogOpen}
          pending={reopenUser.isPending}
          problem={reopenUser.isError ? reopenProblem(reopenUser.error) : null}
          user={user}
        />
      ) : null}

      {showDeleteAction ? (
        <Dialog
          onOpenChange={(next) => (deleteUser.isPending ? undefined : handleDeleteDialogChange(next))}
          open={deleteDialogOpen}
        >
          <DialogContent closeLabel={t('users.actions.close')}>
            <DialogHeader>
              <DialogTitle>
                {t('users.overview.deleteConfirmTitle', { name: fullName })}
              </DialogTitle>
              <DialogDescription>{t('users.overview.deleteConfirmBody')}</DialogDescription>
              <p className="text-sm text-muted-foreground">{t('users.overview.deleteHint')}</p>
            </DialogHeader>
            {deleteUser.isError ? (
              <Alert variant="destructive">
                {getApiErrorCode(deleteUser.error) === 'DEPOSIT_PENDING'
                  ? t('users.overview.deleteDepositPendingError')
                  : t('users.overview.deleteError')}
              </Alert>
            ) : null}
            <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
              <Button
                disabled={deleteUser.isPending}
                onClick={() => handleDeleteDialogChange(false)}
                variant="outline"
              >
                {t('users.actions.cancel')}
              </Button>
              <Button
                disabled={deleteUser.isPending}
                onClick={() => void handleConfirmDelete()}
                variant="destructive"
              >
                {t('users.actions.deleteAccount')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
