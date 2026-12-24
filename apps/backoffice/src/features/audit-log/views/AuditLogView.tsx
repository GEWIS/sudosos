import { ApiError, canOpenAuditLog, useAuditLog, useSession, useUser } from '@sudosos/api';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { userFullName } from '../../../lib/format.pure';
import { AuditLogContent, type AuditLogState } from '../components/AuditLogContent';
import { actorLink, canReadPeople, objectLink } from '../hooks/entry.pure';
import {
  applyFilters,
  EMPTY_SEARCH,
  objectSearch,
  parseAuditLogSearch,
  personSearch,
  toAuditLogFilters,
  toggleOpen,
  toSearchParams,
  type AuditLogSearch,
} from '../hooks/search.pure';

export function AuditLogView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const { can } = useSession();
  const navigate = useNavigate();
  const search = parseAuditLogSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const [knownPerson, setKnownPerson] = useState<{ id: number; label: string }>();

  const allowed = canOpenAuditLog(can);
  const readsPeople = canReadPeople(can);
  const log = useAuditLog(toAuditLogFilters(search), allowed);

  const knownName = knownPerson?.id === search.actor ? knownPerson?.label : undefined;
  const asksForName = search.actor !== undefined && knownName === undefined && allowed && readsPeople;
  const person = useUser(search.actor ?? 0, asksForName);
  let personName = knownName;
  if (search.actor !== undefined && personName === undefined) {
    if (person.data) personName = userFullName(person.data);
    else personName = asksForName && person.isPending ? '' : t('filters.account', { id: search.actor });
  }

  const status = log.error instanceof ApiError ? log.error.status : undefined;
  const totalCount = log.data?._pagination.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const pastTheEnd = log.data !== undefined && !log.isPlaceholderData && search.page > lastPage;

  let state: AuditLogState = 'loading';
  if (!allowed || status === 403) state = 'noAccess';
  else if (status === 503) state = 'maintenance';
  else if (pastTheEnd) state = 'loading';
  else if (log.data) state = 'loaded';
  else if (log.isError) state = 'error';

  function go(next: AuditLogSearch, replace = false) {
    void navigate({ to: '/audit-log', search: toSearchParams(next), replace, resetScroll: false });
  }

  return (
    <>
      {pastTheEnd ? (
        <Navigate replace search={toSearchParams({ ...search, page: lastPage })} to="/audit-log" />
      ) : null}
      <AuditLogContent
        canReadPeople={readsPeople}
        entries={log.data?.records ?? []}
        linkToActor={(entry) => actorLink(entry, can)}
        linkToObject={(entry) => objectLink(entry, can)}
        onClear={() => go({ ...EMPTY_SEARCH, pageSize: search.pageSize })}
        onFilter={(patch, replace) => go(applyFilters(search, patch), replace)}
        onPageChange={(page) => go({ ...search, page, open: [] })}
        onPageSizeChange={(pageSize) => go({ ...search, pageSize, page: 1, open: [] })}
        onPickPerson={setKnownPerson}
        onRetry={() => void log.refetch()}
        onShowObject={(kind, id) => go(objectSearch(search, kind, id))}
        onShowPerson={(shown) => {
          setKnownPerson(shown);
          go(personSearch(search, shown.id));
        }}
        onToggle={(entryId) => go(toggleOpen(search, entryId), true)}
        personName={personName}
        refreshFailed={log.isError && log.data !== undefined}
        refreshing={log.isPlaceholderData}
        search={search}
        state={state}
        totalCount={totalCount}
        trail={[{ label: t('title'), to: '/audit-log', search: toSearchParams(search) }]}
      />
    </>
  );
}
