import { useSession, useUsersList } from '@sudosos/api';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { CreateAccountDialog, type CreateAccountOutcome } from '../components/CreateAccountDialog';
import {
  UsersDirectoryContent,
  type UsersDirectoryState,
} from '../components/UsersDirectoryContent';
import {
  parseUsersSearch,
  toUsersListParams,
  toUsersSearchParams,
  type UsersDirectorySearch,
} from '../hooks/users.pure';

declare module '@tanstack/react-router' {
  interface HistoryState {
    activationFailed?: boolean;
  }
}

const REQUIRED_LIST_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function UsersDirectoryView() {
  const { t } = useTranslation();
  const { can } = useSession();
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseUsersSearch(rawSearch);
  const [createOpen, setCreateOpen] = useState(false);
  const [activationWarning, setActivationWarning] = useState(false);

  const canList = REQUIRED_LIST_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );
  const canCreate = can('create', 'all', 'User', '*');
  const canActivate = can('update', 'all', 'User', 'active');
  const canSeeEmail = can('get', 'all', 'User', 'email');

  const listQuery = useUsersList(toUsersListParams(search), canList);

  const state: UsersDirectoryState = listQuery.isError
    ? 'error'
    : listQuery.isSuccess
      ? 'loaded'
      : 'loading';

  function handleSearchChange(patch: Partial<UsersDirectorySearch>) {
    const next: UsersDirectorySearch = { ...search, ...patch };
    void navigate({
      to: '/users',
      resetScroll: false,
      search: toUsersSearchParams(next),
      replace: 'q' in patch,
    });
  }

  function handleClearFilters() {
    void navigate({
      to: '/users',
      resetScroll: false,
      search: toUsersSearchParams({
        ...parseUsersSearch({}),
        pageSize: search.pageSize,
      }),
    });
  }

  function handleSelectUser(userId: number) {
    void navigate({
      to: '/users/$userId',
      params: { userId: String(userId) },
      state: breadcrumbLinkState([{ label: t('users.actions.backToUsers'), to: '/users' }]),
    });
  }

  function handleCreated(userId: number, outcome: CreateAccountOutcome) {
    setActivationWarning(outcome.activationFailed);
    if (!canList) return;
    void navigate({
      to: '/users/$userId',
      params: { userId: String(userId) },
      ...(outcome.activationFailed ? { state: { activationFailed: true } } : {}),
    });
  }

  return (
    <>
      <UsersDirectoryContent
        activationWarning={activationWarning}
        canCreate={canCreate}
        canList={canList}
        canSeeEmail={canSeeEmail}
        onClearFilters={handleClearFilters}
        onOpenCreate={() => {
          setActivationWarning(false);
          setCreateOpen(true);
        }}
        onRetry={() => void listQuery.refetch()}
        onSearchChange={handleSearchChange}
        onSelectUser={handleSelectUser}
        search={search}
        state={state}
        totalCount={listQuery.data?._pagination.count ?? 0}
        users={listQuery.data?.records ?? []}
      />
      {canCreate ? (
        <CreateAccountDialog
          canActivate={canActivate}
          onCreated={handleCreated}
          onOpenChange={setCreateOpen}
          open={createOpen}
        />
      ) : null}
    </>
  );
}
