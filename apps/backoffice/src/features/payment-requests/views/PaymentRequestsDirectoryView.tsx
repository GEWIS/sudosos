import {
  canOpenPaymentRequests,
  paymentRequestFailure,
  usePaymentRequests,
  useSession,
} from '@sudosos/api';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { BeneficiaryBadge } from '../components/BeneficiaryBadge';
import { CreatePaymentRequestDialog } from '../components/CreatePaymentRequestDialog';
import {
  PaymentRequestsDirectoryContent,
  type DirectoryState,
} from '../components/PaymentRequestsDirectoryContent';
import { UserFilter } from '../components/UserFilter';
import {
  hasActiveFilters,
  parsePaymentRequestsSearch,
  toListParams,
  toSearchParams,
  type PaymentRequestsSearch,
} from '../hooks/payment-requests.pure';

export function PaymentRequestsDirectoryView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const { can } = useSession();
  const navigate = useNavigate();
  const search = parsePaymentRequestsSearch(
    useSearch({ strict: false }) as Record<string, unknown>,
  );
  const [dialog, setDialog] = useState({ open: false, session: 0 });
  const [createUnknown, setCreateUnknown] = useState(false);

  const canList = canOpenPaymentRequests(can);
  const canReadUsers = can('get', 'all', 'User', '*');
  const canCreate = can('create', 'all', 'PaymentRequest', '*') && canReadUsers;
  const canReadBalance = can('get', 'all', 'Balance', '*');

  const list = usePaymentRequests(toListParams(search), canList);
  const failure = list.isError ? paymentRequestFailure(list.error).kind : null;
  const totalCount = list.data?._pagination.count ?? 0;
  const lastPage = Math.ceil(totalCount / search.pageSize);
  const pastTheEnd = list.data?.records.length === 0 && lastPage > 0 && search.page > lastPage;
  const listShowsNewest = !list.isError && !hasActiveFilters(search) && search.page === 1;

  let state: DirectoryState = 'loading';
  if (!canList || failure === 'forbidden') state = 'noAccess';
  else if (failure === 'not-enabled') state = 'notEnabled';
  else if (failure === 'maintenance') state = 'maintenance';
  else if (pastTheEnd) state = 'loading';
  else if (list.data) state = 'loaded';
  else if (failure) state = 'error';

  const trail: readonly BreadcrumbCrumb[] = [
    { label: t('title'), to: '/payment-requests', search: toSearchParams(search) },
  ];

  function handleSearchChange(patch: Partial<PaymentRequestsSearch>) {
    void navigate({
      to: '/payment-requests',
      search: toSearchParams({ ...search, ...patch }),
      replace: 'from' in patch || 'till' in patch,
    });
  }

  function showEverything() {
    void navigate({
      to: '/payment-requests',
      search: toSearchParams({ ...parsePaymentRequestsSearch({}), pageSize: search.pageSize }),
    });
  }

  return (
    <>
      {pastTheEnd ? (
        <Navigate
          replace
          search={toSearchParams({ ...search, page: lastPage })}
          to="/payment-requests"
        />
      ) : null}
      <PaymentRequestsDirectoryContent
        beneficiaryBadge={
          canReadUsers ? (userId) => <BeneficiaryBadge userId={userId} /> : undefined
        }
        beneficiaryFilter={
          canReadUsers ? (
            <UserFilter
              label={t('filters.beneficiaryLabel')}
              onChange={(forId) => handleSearchChange({ forId, page: 1 })}
              placeholder={t('filters.beneficiaryPlaceholder')}
              userId={search.forId}
            />
          ) : undefined
        }
        canCreate={canCreate}
        creatorFilter={
          canReadUsers ? (
            <UserFilter
              label={t('filters.creatorLabel')}
              onChange={(createdById) => handleSearchChange({ createdById, page: 1 })}
              placeholder={t('filters.creatorPlaceholder')}
              userId={search.createdById}
            />
          ) : undefined
        }
        onClearFilters={showEverything}
        onCreate={() =>
          setDialog((current) => ({
            open: true,
            session: createUnknown ? current.session : current.session + 1,
          }))
        }
        onRetry={() => void list.refetch()}
        onSearchChange={handleSearchChange}
        onSelect={(uuid) =>
          void navigate({
            to: '/payment-requests/$uuid',
            params: { uuid },
            state: breadcrumbLinkState(trail),
          })
        }
        refreshFailed={list.isError && list.data !== undefined}
        refreshing={list.isFetching && list.data !== undefined}
        requests={list.data?.records ?? []}
        search={search}
        state={state}
        totalCount={totalCount}
        trail={trail}
      />
      {canCreate ? (
        <CreatePaymentRequestDialog
          canReadBalance={canReadBalance}
          listFetchedAt={listShowsNewest ? list.dataUpdatedAt : 0}
          key={dialog.session}
          onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
          onUnknownOutcome={setCreateUnknown}
          onViewList={() => {
            setDialog((current) => ({ ...current, open: false }));
            showEverything();
            void list.refetch();
          }}
          open={dialog.open}
        />
      ) : null}
    </>
  );
}
