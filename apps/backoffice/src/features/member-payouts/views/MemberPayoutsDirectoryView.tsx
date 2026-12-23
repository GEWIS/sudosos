import { canOpenMemberPayouts, usePayoutRequestsList, useSession } from '@sudosos/api';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { CreatePayoutDialog } from '../components/CreatePayoutDialog';
import {
  MemberPayoutsDirectoryContent,
  type MemberPayoutsDirectoryState,
} from '../components/MemberPayoutsDirectoryContent';
import { PayoutUserFilter } from '../components/PayoutUserFilter';
import {
  canLookUpPayoutUsers,
  parseMemberPayoutsSearch,
  toMemberPayoutsSearchParams,
  toPayoutRequestsListParams,
  type MemberPayoutsSearch,
} from '../hooks/member-payouts.pure';

const TYPED_FILTERS = ['from', 'till'] as const;

function definedStringParams(search: MemberPayoutsSearch): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(toMemberPayoutsSearchParams(search))) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

export function MemberPayoutsDirectoryView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const { can } = useSession();
  const navigate = useNavigate();
  const search = parseMemberPayoutsSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const [createOpen, setCreateOpen] = useState(false);

  const canList = canOpenMemberPayouts(can);
  const canLookUpUsers = canLookUpPayoutUsers(can);
  const canCreate = can('create', 'all', 'PayoutRequest', '*') && canLookUpUsers;
  const canReadBalance = can('get', 'all', 'Balance', '*');

  const list = usePayoutRequestsList(toPayoutRequestsListParams(search), canList);
  const totalCount = list.data?._pagination.count ?? 0;
  const lastPage = Math.ceil(totalCount / search.pageSize);
  const pastTheEnd =
    list.data?.records.length === 0 && lastPage > 0 && search.page > lastPage;

  const state: MemberPayoutsDirectoryState = pastTheEnd
    ? 'loading'
    : list.data
      ? 'loaded'
      : list.isError
        ? 'error'
        : 'loading';

  const trail: readonly BreadcrumbCrumb[] = [
    {
      label: t('title'),
      to: '/member-payouts',
      search: definedStringParams(search),
    },
  ];

  function handleSearchChange(patch: Partial<MemberPayoutsSearch>) {
    void navigate({
      to: '/member-payouts',
      search: toMemberPayoutsSearchParams({ ...search, ...patch }),
      replace: TYPED_FILTERS.some((key) => key in patch),
    });
  }

  function handleClearFilters() {
    void navigate({
      to: '/member-payouts',
      search: toMemberPayoutsSearchParams({
        ...parseMemberPayoutsSearch({}),
        pageSize: search.pageSize,
      }),
    });
  }

  return (
    <>
      {pastTheEnd ? (
        <Navigate
          replace
          search={toMemberPayoutsSearchParams({ ...search, page: lastPage })}
          to="/member-payouts"
        />
      ) : null}
      <MemberPayoutsDirectoryContent
        approverFilter={
          canLookUpUsers ? (
            <PayoutUserFilter
              label={t('filters.approverLabel')}
              onChange={(approvedById) => handleSearchChange({ approvedById, page: 1 })}
              placeholder={t('filters.approverPlaceholder')}
              userId={search.approvedById}
            />
          ) : undefined
        }
        canCreate={canCreate}
        canList={canList}
        onClearFilters={handleClearFilters}
        onNewPayout={() => setCreateOpen(true)}
        onRetry={() => void list.refetch()}
        onSearchChange={handleSearchChange}
        onSelectPayout={(payoutId) =>
          void navigate({
            to: '/member-payouts/$payoutId',
            params: { payoutId: String(payoutId) },
            state: breadcrumbLinkState(trail),
          })
        }
        payouts={list.data?.records ?? []}
        requesterFilter={
          canLookUpUsers ? (
            <PayoutUserFilter
              label={t('filters.requesterLabel')}
              onChange={(requestedById) => handleSearchChange({ requestedById, page: 1 })}
              placeholder={t('filters.requesterPlaceholder')}
              userId={search.requestedById}
            />
          ) : undefined
        }
        search={search}
        state={state}
        totalCount={totalCount}
        trail={trail}
      />
      {canCreate ? (
        <CreatePayoutDialog
          canReadBalance={canReadBalance}
          onCreated={(created) => {
            setCreateOpen(false);
            void navigate({
              to: '/member-payouts/$payoutId',
              params: { payoutId: String(created.id) },
              state: breadcrumbLinkState(trail),
            });
          }}
          onOpenChange={setCreateOpen}
          open={createOpen}
        />
      ) : null}
    </>
  );
}
