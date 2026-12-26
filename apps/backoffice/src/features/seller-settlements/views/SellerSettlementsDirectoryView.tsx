import {
  activeOrgans,
  canOpenSellerSettlements,
  useOrganBalancesToSettle,
  useSellerPayoutsList,
  useSession,
} from '@sudosos/api';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  breadcrumbLinkState,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import { OrganFilter } from '../components/OrganFilter';
import {
  SellerSettlementsDirectoryContent,
  type SellerSettlementsDirectoryState,
} from '../components/SellerSettlementsDirectoryContent';
import {
  canReadOrganUsers,
  parseSellerSettlementsSearch,
  toSellerPayoutsListParams,
  toSellerSettlementsSearchParams,
  type SellerSettlementsSearch,
} from '../hooks/seller-settlements.pure';

const TYPED_FILTERS = ['from', 'till', 'q'] as const;

export function SellerSettlementsDirectoryView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const { can, organs } = useSession();
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseSellerSettlementsSearch(rawSearch);

  const visibleOrgans = activeOrgans(organs);
  const canListAll = can('get', 'all', 'SellerPayout', '*');
  const canOpen = canOpenSellerSettlements(can, organs);
  const isOrganScoped = !canListAll && canOpen;
  const canCreate = can('create', 'all', 'SellerPayout', '*');
  const canReadAllBalances = can('get', 'all', 'Balance', '*');
  const canShowReadyTab = canCreate && canReadAllBalances;
  const canLookUpOrgans = canListAll && canReadOrganUsers(can);

  const forcedOrganId = isOrganScoped
    ? (visibleOrgans.find((o) => o.id === search.organId)?.id ?? visibleOrgans[0]?.id)
    : undefined;

  const list = useSellerPayoutsList(
    toSellerPayoutsListParams(search, forcedOrganId),
    canOpen && (!isOrganScoped || forcedOrganId !== undefined),
  );
  const readyBalances = useOrganBalancesToSettle(canShowReadyTab);

  const totalCount = list.data?._pagination.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const pastTheEnd =
    canOpen && list.data !== undefined && totalCount > 0 && search.page > lastPage;

  const trail: readonly BreadcrumbCrumb[] = [{ label: t('title'), to: '/seller-settlements' }];

  const state: SellerSettlementsDirectoryState = !canOpen
    ? 'noAccess'
    : list.isError
      ? 'failed'
      : list.data === undefined
        ? 'loading'
        : 'ready';

  function handleSearchChange(patch: Partial<SellerSettlementsSearch>) {
    void navigate({
      to: '/seller-settlements',
      search: toSellerSettlementsSearchParams({ ...search, ...patch }),
      replace: TYPED_FILTERS.some((key) => key in patch),
    });
  }

  function handleClearFilters() {
    void navigate({
      to: '/seller-settlements',
      search: toSellerSettlementsSearchParams({
        ...parseSellerSettlementsSearch({}),
        tab: search.tab,
        organId: isOrganScoped ? forcedOrganId : undefined,
        pageSize: search.pageSize,
      }),
    });
  }

  const organFilterNode = isOrganScoped ? (
    <OrganFilter
      label={t('filters.organLabel')}
      onChange={(organId) => handleSearchChange({ organId, page: 1 })}
      organId={forcedOrganId}
      placeholder={t('filters.organPlaceholder')}
      scopedOrgans={visibleOrgans}
    />
  ) : canLookUpOrgans ? (
    <OrganFilter
      label={t('filters.organLabel')}
      onChange={(organId) => handleSearchChange({ organId, page: 1 })}
      organId={search.organId}
      placeholder={t('filters.organPlaceholder')}
    />
  ) : undefined;

  return (
    <>
      {pastTheEnd ? (
        <Navigate
          replace
          search={toSellerSettlementsSearchParams({ ...search, page: lastPage })}
          to="/seller-settlements"
        />
      ) : null}
      <SellerSettlementsDirectoryContent
        canCreate={canCreate}
        canShowReadyTab={canShowReadyTab}
        isOrganScoped={isOrganScoped}
        onClearFilters={handleClearFilters}
        onNewSettlement={() =>
          void navigate({
            to: '/seller-settlements/new',
            state: breadcrumbLinkState(trail),
          })
        }
        onRetry={() => void list.refetch()}
        onRetryReady={() => void readyBalances.refetch()}
        onSearchChange={handleSearchChange}
        onSelectPayout={(settlementId) =>
          void navigate({
            to: '/seller-settlements/$settlementId',
            params: { settlementId: String(settlementId) },
            state: breadcrumbLinkState(trail),
          })
        }
        onSettleOrgan={(organId) =>
          void navigate({
            to: '/seller-settlements/new',
            search: { organId },
            state: breadcrumbLinkState(trail),
          })
        }
        onTabChange={(tab) => handleSearchChange({ tab, page: 1 })}
        organFilter={organFilterNode}
        payouts={list.data?.records ?? []}
        readyFailed={readyBalances.isError && readyBalances.data === undefined}
        readyLoading={readyBalances.isPending && readyBalances.data === undefined}
        readyOrgans={readyBalances.data?.records ?? []}
        search={search}
        state={state}
        totalCount={totalCount}
        trail={trail}
      />
    </>
  );
}
