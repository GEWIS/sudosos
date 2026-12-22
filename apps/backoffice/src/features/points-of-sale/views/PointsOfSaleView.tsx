import { useCatalogOrgans, usePointsOfSaleList, useRoles, useSession } from '@sudosos/api';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { CreatePointOfSaleDialog } from '../components/CreatePointOfSaleDialog';
import { PointsOfSaleDirectoryContent } from '../components/PointsOfSaleDirectoryContent';
import {
  canListOrgans,
  canListRoles,
  organFilterOptions,
  parsePosSearch,
  posOwnerOptions,
  toListState,
  toPosListParams,
  toPosSearchParams,
  type PosSearch,
} from '../hooks/pos.pure';

export function PointsOfSaleView() {
  const { can, organs: sessionOrgans } = useSession();
  const navigate = useNavigate();
  const search = parsePosSearch(useSearch({ strict: false }));
  const [createOpen, setCreateOpen] = useState(false);

  const mayListOrgans = canListOrgans(can);
  const mayListRoles = canListRoles(can);
  const listQuery = usePointsOfSaleList(toPosListParams(search));
  const organsQuery = useCatalogOrgans(mayListOrgans);
  const owners = posOwnerOptions(can, organsQuery.data, sessionOrgans);
  const canCreate = owners.length > 0;
  const rolesQuery = useRoles({ enabled: canCreate && createOpen && mayListRoles });

  function openSearch(next: PosSearch, replace = false) {
    void navigate({
      to: '/points-of-sale',
      search: toPosSearchParams(next),
      replace,
      resetScroll: false,
    });
  }

  return (
    <>
      <PointsOfSaleDirectoryContent
        canCreate={canCreate}
        onClearFilters={() => openSearch(parsePosSearch({ pageSize: search.pageSize }))}
        onCreate={() => setCreateOpen(true)}
        onRetry={() => void listQuery.refetch()}
        onSearchChange={(patch) => openSearch({ ...search, ...patch }, 'q' in patch)}
        organs={organFilterOptions(organsQuery.data ?? [])}
        pointsOfSale={listQuery.data?.records ?? []}
        refreshing={listQuery.isPlaceholderData}
        search={search}
        showOwnerFilter={mayListOrgans}
        state={toListState(listQuery)}
        totalCount={listQuery.data?._pagination.count ?? 0}
      />
      {canCreate ? (
        <CreatePointOfSaleDialog
          canPickContainers={can('get', 'all', 'Container', '*')}
          canPickRoles={mayListRoles}
          onCreated={(posId) =>
            void navigate({ to: '/points-of-sale/$posId', params: { posId: String(posId) } })
          }
          onOpenChange={setCreateOpen}
          open={createOpen}
          organs={owners}
          roles={(rolesQuery.data ?? []).filter((role) => !role.systemDefault)}
          rolesState={toListState(rolesQuery)}
        />
      ) : null}
    </>
  );
}
