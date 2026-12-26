import {
  canOpenUsers,
  useDeletePointOfSale,
  usePointOfSale,
  usePointOfSaleAssociates,
  usePointOfSaleTransaction,
  usePointOfSaleTransactions,
  useRoles,
  useSession,
  useUnpairPointOfSale,
  useUpdatePointOfSale,
  type PointOfSaleWithContainersResponse,
  type UpdatePointOfSaleRequest,
} from '@sudosos/api';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import {
  PointOfSaleDetailContent,
  type PosDetailState,
} from '../components/PointOfSaleDetailContent';
import { PosAssociatesTab } from '../components/PosAssociatesTab';
import { PosOverviewTab } from '../components/PosOverviewTab';
import { PosTransactionDialog, type PosTransactionState } from '../components/PosTransactionDialog';
import { PosTransactionsTab } from '../components/PosTransactionsTab';
import {
  canListRoles,
  isUnavailable,
  parsePosDetailSearch,
  parsePositiveInt,
  posRelation,
  toggleId,
  toListState,
  toPosDetailSearchParams,
  type PosDetailSearch,
  type PosDetailTab,
} from '../hooks/pos.pure';

interface TabProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  trail: readonly BreadcrumbCrumb[];
}

function OverviewTab({
  pointOfSale,
  trail,
  canEdit,
  canOpenUsers,
  isDeleting,
  isSaving,
  openContainerIds,
  onToggleContainer,
  onSave,
}: TabProps & {
  canEdit: boolean;
  canOpenUsers: boolean;
  isDeleting: boolean;
  isSaving: boolean;
  openContainerIds: readonly number[];
  onToggleContainer: (id: number) => void;
  onSave: (body: UpdatePointOfSaleRequest) => Promise<unknown>;
}) {
  const { can, user, organs } = useSession();
  const canPickRoles = canListRoles(can);
  const rolesQuery = useRoles({ enabled: canEdit && canPickRoles });

  return (
    <PosOverviewTab
      canEdit={canEdit}
      canEditContainer={(ownerId) =>
        can('update', posRelation(ownerId, user?.id, organs), 'Container', '*')
      }
      canListContainers={can('get', 'all', 'Container', '*')}
      canOpenProducts={can('get', 'all', 'Product', '*')}
      canOpenUsers={canOpenUsers}
      canPickRoles={canPickRoles}
      isDeleting={isDeleting}
      isSaving={isSaving}
      key={pointOfSale.id}
      onSave={onSave}
      onToggleContainer={onToggleContainer}
      openContainerIds={openContainerIds}
      pointOfSale={pointOfSale}
      roles={(rolesQuery.data ?? []).filter((role) => !role.systemDefault)}
      rolesState={toListState(rolesQuery)}
      trail={trail}
    />
  );
}

interface LoadedDetailProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  search: PosDetailSearch;
  tabs: readonly PosDetailTab[];
  canOpenUsers: boolean;
  onTabChange: (tab: PosDetailTab) => void;
  onRetry: () => void;
  openSearch: (patch: Partial<PosDetailSearch>, replace?: boolean) => void;
}

function LoadedPointOfSaleDetail({
  pointOfSale,
  search,
  tabs,
  canOpenUsers,
  onTabChange,
  onRetry,
  openSearch,
}: LoadedDetailProps) {
  const { can, user, organs } = useSession();
  const navigate = useNavigate();
  const update = useUpdatePointOfSale(pointOfSale.id);
  const unpair = useUnpairPointOfSale();
  const remove = useDeletePointOfSale(pointOfSale.id);
  const relation = posRelation(pointOfSale.owner.id, user?.id, organs);
  const canEdit = can('update', relation, 'PointOfSale', '*');
  const canDelete = can('delete', relation, 'PointOfSale', '*');
  const path = { id: pointOfSale.id };

  function renderTab(
    tab: PosDetailTab,
    trail: readonly BreadcrumbCrumb[],
    deleting: boolean,
  ) {
    if (tab === 'associates') return <AssociatesTab pointOfSale={pointOfSale} trail={trail} />;
    if (tab === 'transactions') {
      return (
        <>
          <TransactionsTab
            onOpen={(transaction) => openSearch({ tpage: search.tpage, transaction }, true)}
            onPageChange={(tpage) => openSearch({ tab: 'transactions', tpage })}
            page={search.tpage}
            pointOfSale={pointOfSale}
            trail={trail}
          />
          {search.transaction !== undefined ? (
            <OpenTransaction
              onClose={() => openSearch({ tpage: search.tpage }, true)}
              pointOfSale={pointOfSale}
              trail={trail}
              transactionId={search.transaction}
            />
          ) : null}
        </>
      );
    }
    return (
      <OverviewTab
        canEdit={canEdit}
        canOpenUsers={canOpenUsers}
        isDeleting={deleting}
        isSaving={update.isPending}
        key={pointOfSale.id}
        onSave={(body) => update.mutateAsync({ path, body })}
        onToggleContainer={(id) => openSearch({ open: toggleId(search.open, id) }, true)}
        openContainerIds={search.open}
        pointOfSale={pointOfSale}
        trail={trail}
      />
    );
  }

  return (
    <PointOfSaleDetailContent
      canDelete={canDelete}
      canEdit={canEdit}
      isDeleting={remove.isPending}
      isSaving={update.isPending}
      isUnpairing={unpair.isPending}
      onDelete={async () => {
        await remove.mutateAsync({ path });
        await navigate({ to: '/points-of-sale' });
      }}
      onRetry={onRetry}
      onTabChange={onTabChange}
      onUnpair={() => unpair.mutateAsync({ path })}
      pointOfSale={pointOfSale}
      renderTab={renderTab}
      search={search}
      state="loaded"
      tabs={tabs}
    />
  );
}

function AssociatesTab({ pointOfSale, trail }: TabProps) {
  const { can } = useSession();
  const query = usePointOfSaleAssociates(pointOfSale.id);

  return (
    <PosAssociatesTab
      associates={query.data}
      canOpenUsers={canOpenUsers(can)}
      canSeeEmail={can('get', 'all', 'User', 'email')}
      cashierRoleNames={pointOfSale.cashierRoles.map((role) => role.name)}
      onRetry={() => void query.refetch()}
      selfService={pointOfSale.useAuthentication}
      state={toListState(query)}
      trail={trail}
    />
  );
}

function OpenTransaction({
  pointOfSale,
  trail,
  transactionId,
  onClose,
}: TabProps & { transactionId: number; onClose: () => void }) {
  const { can } = useSession();
  const query = usePointOfSaleTransaction(transactionId, pointOfSale.id);
  const transaction = query.data === 'notFound' ? undefined : query.data;

  let state: PosTransactionState = 'loading';
  if (query.data === 'notFound' || isUnavailable(query.error)) state = 'not-found';
  else if (transaction) state = 'loaded';
  else if (query.isError) state = 'error';

  return (
    <PosTransactionDialog
      canOpenUsers={canOpenUsers(can)}
      onClose={onClose}
      onRetry={() => void query.refetch()}
      state={state}
      tillUserId={pointOfSale.user.id}
      trail={trail}
      transaction={transaction}
      transactionId={transactionId}
    />
  );
}

function TransactionsTab({
  pointOfSale,
  trail,
  page,
  onOpen,
  onPageChange,
}: TabProps & {
  page: number;
  onOpen: (transactionId: number) => void;
  onPageChange: (page: number) => void;
}) {
  const { can } = useSession();
  const query = usePointOfSaleTransactions(pointOfSale.id, page);

  return (
    <PosTransactionsTab
      canOpenUsers={canOpenUsers(can)}
      onOpen={onOpen}
      onPageChange={onPageChange}
      onRetry={() => void query.refetch()}
      page={page}
      state={toListState(query)}
      tillUserId={pointOfSale.user.id}
      totalCount={query.data?._pagination.count ?? 0}
      trail={trail}
      transactions={query.data?.records ?? []}
    />
  );
}

export function PointOfSaleDetailView() {
  const { can, user, organs } = useSession();
  const navigate = useNavigate();
  const params: { posId?: string } = useParams({ strict: false });
  const search = parsePosDetailSearch(useSearch({ strict: false }));
  const posId = parsePositiveInt(params.posId);
  const query = usePointOfSale(posId ?? 0, posId !== undefined);
  const pointOfSale = query.data;

  let state: PosDetailState = 'loading';
  if (posId === undefined || isUnavailable(query.error)) state = 'not-found';
  else if (pointOfSale) state = 'loaded';
  else if (query.isError) state = 'error';

  const tabs: PosDetailTab[] = ['overview', 'associates'];
  if (pointOfSale) {
    const relation = posRelation(pointOfSale.owner.id, user?.id, organs);
    if (can('get', relation, 'Transaction', '*')) tabs.push('transactions');
  }

  function openSearch(patch: Partial<PosDetailSearch>, replace = false) {
    void navigate({
      to: '/points-of-sale/$posId',
      params: { posId: String(posId) },
      search: toPosDetailSearchParams({ ...search, tpage: 1, transaction: undefined, ...patch }),
      state: (previous) => previous,
      replace,
      resetScroll: false,
    });
  }

  if (pointOfSale && state === 'loaded') {
    return (
      <LoadedPointOfSaleDetail
        canOpenUsers={canOpenUsers(can)}
        key={pointOfSale.id}
        onRetry={() => void query.refetch()}
        onTabChange={(tab) => openSearch({ tab })}
        openSearch={openSearch}
        pointOfSale={pointOfSale}
        search={search}
        tabs={tabs}
      />
    );
  }

  return (
    <PointOfSaleDetailContent
      onRetry={() => void query.refetch()}
      onTabChange={(tab) => openSearch({ tab })}
      pointOfSale={pointOfSale}
      renderTab={() => null}
      search={search}
      state={state}
      tabs={tabs}
    />
  );
}
