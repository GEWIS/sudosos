import {
  activeOrgans,
  useCreateTransfer,
  usePointOfSaleLookup,
  useProductLookup,
  useSession,
  useTransactions,
  useTransfers,
  useTransferSummary,
  type CanCheck,
} from '@sudosos/api';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  readBreadcrumbTrail,
} from '../../../layouts/breadcrumb.pure';
import { TransfersTabContent } from '../components/TransfersTabContent';
import { TransactionsTabContent } from '../components/TransactionsTabContent';
import { TransactionsTransfersWorkspaceContent } from '../components/TransactionsTransfersWorkspaceContent';
import { NewTransferDialog } from '../components/NewTransferDialog';
import { searchRecord, userFullName } from '../../../lib/format.pure';
import {
  availableTransactionsTransfersTabs,
  parseTransactionsTransfersSearch,
  resolveTransactionsTransfersTab,
  toTransactionsListQuery,
  toTransactionsTransfersSearchParams,
  toTransfersListQuery,
  toTransferSummaryQuery,
  type TransactionsTransfersSearch,
  type TransactionsTransfersTab,
} from '../hooks/searchParams.pure';
import type { TransferFormValues } from '../hooks/transferForm.pure';
import { buildTransferRequest, parseAccountId } from '../hooks/transferForm.pure';

const REQUIRED_USER_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

function listState(query: { isError: boolean; isSuccess: boolean }) {
  if (query.isError) return 'error' as const;
  if (query.isSuccess) return 'loaded' as const;
  return 'loading' as const;
}

function hasUserList(can: CanCheck): boolean {
  return REQUIRED_USER_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute));
}

function transactionUserIds(values: TransferFormValues): number[] {
  const from = parseAccountId(values.fromId);
  const to = parseAccountId(values.toId);
  return [from, to].filter((id): id is number => id !== undefined);
}

export function TransactionsTransfersView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const session = useSession();
  const { can, organs: sessionOrgans } = session;
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseTransactionsTransfersSearch(rawSearch);
  const trail = readBreadcrumbTrail(useLocation({ select: (location) => location.state }));
  const [clearVersion, setClearVersion] = useState(0);
  const [newTransferOpen, setNewTransferOpen] = useState(false);

  const tabs = availableTransactionsTransfersTabs(can);
  const activeTab = resolveTransactionsTransfersTab(search.tab, tabs);
  const canListAllTransactions = can('get', 'all', 'Transaction', '*');
  const canListOrganTransactions = can('get', 'organ', 'Transaction', '*');
  const canListTransfers = can('get', 'all', 'Transfer', '*');
  const canCreateTransfer = can('create', 'all', 'Transfer', '*');
  const canListUsers = hasUserList(can);
  const canListPointsOfSale = can('get', 'all', 'PointOfSale', '*');
  const canListProducts = can('get', 'all', 'Product', '*');
  const organMode = activeTab === 'transactions' && !canListAllTransactions && canListOrganTransactions;
  const organs = activeOrgans(sessionOrgans).map((organ) => ({
    id: organ.id,
    name: userFullName(organ),
  }));
  const selectedOrganId = organMode
    ? (organs.find((organ) => organ.id === search.organ)?.id ?? organs[0]?.id)
    : undefined;

  const transactionQuery = useTransactions(
    toTransactionsListQuery(search, organMode ? { organId: selectedOrganId } : {}),
    activeTab === 'transactions' &&
      (canListAllTransactions || (canListOrganTransactions && selectedOrganId !== undefined)),
  );
  const pointsOfSaleQuery = usePointOfSaleLookup(activeTab === 'transactions' && canListPointsOfSale);
  const productsQuery = useProductLookup('', activeTab === 'transactions' && canListProducts);
  const summaryQuery = useTransferSummary(
    toTransferSummaryQuery(search),
    activeTab === 'transfers' && canListTransfers,
  );
  const transfersQuery = useTransfers(toTransfersListQuery(search), activeTab === 'transfers' && canListTransfers);
  const createTransfer = useCreateTransfer();

  function go(next: TransactionsTransfersSearch, replace = false): void {
    void navigate({
      to: '/transactions-transfers',
      search: searchRecord(toTransactionsTransfersSearchParams(next)),
      state: breadcrumbLinkState(trail),
      replace,
    });
  }

  function handleSearchChange(patch: Partial<TransactionsTransfersSearch>): void {
    const next: TransactionsTransfersSearch = {
      ...search,
      tab: activeTab ?? search.tab,
      ...patch,
    };
    go(next, 'id' in patch);
  }

  function handleTabChange(tab: TransactionsTransfersTab): void {
    go({
      ...parseTransactionsTransfersSearch({}),
      tab,
      pageSize: search.pageSize,
    });
  }

  function handleClearFilters(): void {
    setClearVersion((version) => version + 1);
    go({
      ...parseTransactionsTransfersSearch({}),
      tab: activeTab ?? undefined,
      pageSize: search.pageSize,
    });
  }

  function handleSelectTransaction(id: number): void {
    void navigate({
      to: '/transactions-transfers/transactions/$transactionId',
      params: { transactionId: String(id) },
      state: breadcrumbLinkState([
        {
          label: t('title'),
          to: '/transactions-transfers',
          search: searchRecord(toTransactionsTransfersSearchParams({ ...search, tab: 'transactions' })),
        },
      ]),
    });
  }

  function handleSelectTransfer(id: number): void {
    void navigate({
      to: '/transactions-transfers/transfers/$transferId',
      params: { transferId: String(id) },
      state: breadcrumbLinkState(
        extendBreadcrumbTrail(trail, {
          label: t('title'),
          to: '/transactions-transfers',
          search: searchRecord(toTransactionsTransfersSearchParams({ ...search, tab: 'transfers' })),
        }),
      ),
    });
  }

  async function handleCreateTransfer(values: TransferFormValues): Promise<void> {
    const body = buildTransferRequest(values);
    const created = await createTransfer.mutateAsync({
      body,
      affectedUserIds: transactionUserIds(values),
    });
    setNewTransferOpen(false);
    void navigate({
      to: '/transactions-transfers/transfers/$transferId',
      params: { transferId: String(created.id) },
    });
  }

  const workspace = (
    <TransactionsTransfersWorkspaceContent
      activeTab={activeTab}
      availableTabs={tabs}
      canCreateTransfer={canCreateTransfer}
      onOpenNewTransfer={() => setNewTransferOpen(true)}
      onTabChange={handleTabChange}
      trail={trail}
      transactionsContent={
        <TransactionsTabContent
          canListPos={canListPointsOfSale}
          canListProducts={canListProducts}
          canListUsers={canListUsers}
          key={`transactions-${clearVersion}`}
          onClearFilters={handleClearFilters}
          onRetry={() => void transactionQuery.refetch()}
          onSearchChange={handleSearchChange}
          onSelectTransaction={handleSelectTransaction}
          organMode={organMode}
          organs={organs}
          posOptions={(pointsOfSaleQuery.data?.records ?? []).map((pos) => ({
            id: pos.id,
            name: pos.name,
          }))}
          productOptions={(productsQuery.data?.records ?? []).map((product) => ({
            id: product.id,
            name: product.name,
          }))}
          search={search}
          selectedOrganId={selectedOrganId}
          state={listState(transactionQuery)}
          totalCount={transactionQuery.data?._pagination.count ?? 0}
          transactions={transactionQuery.data?.records ?? []}
        />
      }
      transfersContent={
        <TransfersTabContent
          canListUsers={canListUsers}
          key={`transfers-${clearVersion}`}
          onClearFilters={handleClearFilters}
          onRetry={() => void transfersQuery.refetch()}
          onRetrySummary={() => void summaryQuery.refetch()}
          onSearchChange={handleSearchChange}
          onSelectTransfer={handleSelectTransfer}
          search={search}
          state={listState(transfersQuery)}
          summary={summaryQuery.data}
          summaryState={listState(summaryQuery)}
          totalCount={transfersQuery.data?._pagination.count ?? 0}
          trail={trail}
          transfers={transfersQuery.data?.records ?? []}
        />
      }
    />
  );

  return (
    <>
      {workspace}
      {newTransferOpen ? (
        <NewTransferDialog
          canListUsers={canListUsers}
          onClose={() => setNewTransferOpen(false)}
          onCreate={handleCreateTransfer}
        />
      ) : null}
    </>
  );
}
