import {
  canOpenUsers,
  isSessionUser,
  sessionHoldsRole,
  sessionRelationTo,
  useAssignRole,
  usePersonSearch,
  useRole,
  useRolePeople,
  useSession,
  useUnassignRole,
  type RoleWithPermissionsResponse,
} from '@sudosos/api';
import { useState } from 'react';
import { AssignPersonDialog } from '../components/AssignPersonDialog';
import type { RoleChangeStatus } from '../components/ChangeStatus';
import { RemovePersonDialog } from '../components/RemovePersonDialog';
import { RolePeopleTab, type RolePeopleState } from '../components/RolePeopleTab';
import {
  peoplePageCount,
  personChangeError,
  personChoices,
  personName,
  personSearchStatus,
  type PersonChoice,
  type RolePerson,
} from '../hooks/people.pure';
import { permissionRows } from '../hooks/permission-rows.pure';
import { grantsSessionLacks, managesRoles } from '../hooks/role-power.pure';
import { selfLockout, type SelfLockout } from '../hooks/self-lockout.pure';

export interface RolePeoplePanelProps {
  role: RoleWithPermissionsResponse;
  page: number;
  onPageChange: (page: number) => void;
  usedByCashiers: boolean;
  onStatus: (status: RoleChangeStatus) => void;
}

interface PendingRemoval {
  person: RolePerson;
  lockout: SelfLockout | null;
}

const PICKER_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function RolePeoplePanel({
  role,
  page,
  onPageChange,
  usedByCashiers,
  onStatus,
}: RolePeoplePanelProps) {
  const { can, permissions, token } = useSession();
  const [assignOpen, setAssignOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [person, setPerson] = useState<PersonChoice | null>(null);
  const [removal, setRemoval] = useState<PendingRemoval | null>(null);

  const requestedPage = useRolePeople(role.id, page, { enabled: true });
  const shownPage = requestedPage.data
    ? Math.min(page, peoplePageCount(requestedPage.data._pagination.count))
    : page;
  const people = useRolePeople(role.id, shownPage, { enabled: true });
  const { refetch: refetchRole } = useRole(role.id, { enabled: false });

  const query = person === null ? searchText.trim() : '';
  const found = usePersonSearch(query, { enabled: assignOpen });
  const holders = usePersonSearch(query, { enabled: assignOpen, assignedRoleId: role.id });

  const assignRole = useAssignRole();
  const unassignRole = useUnassignRole();

  const rows = permissionRows(role.permissions);
  const canAssign =
    can('create', ['own', 'organ', 'all'], 'Roles', '*') &&
    PICKER_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute));
  const records = people.data?.records ?? [];
  const state: RolePeopleState = people.data ? 'loaded' : people.isError ? 'error' : 'loading';
  const canRemoveAny = can('delete', ['own', 'organ', 'all'], 'Roles', '*');

  function refetchAfterConflict(error: unknown) {
    if (personChangeError(error) !== 'changed-concurrently') return;
    void refetchRole();
    void people.refetch();
  }

  function handleAssign() {
    if (!person || assignRole.isPending) return;
    const { id, name } = person;
    assignRole.mutate(
      { userId: id, roleId: role.id },
      {
        onSuccess: () => {
          setAssignOpen(false);
          onStatus({ kind: 'assigned', name, usedByCashiers });
        },
        onError: refetchAfterConflict,
      },
    );
  }

  function openRemoval(target: RolePerson) {
    unassignRole.reset();
    setRemoval({
      person: target,
      lockout: selfLockout({
        sessionPermissions: permissions,
        rolePermissions: rows,
        sessionHoldsRole: sessionHoldsRole(token, role.id),
        change: { kind: 'remove-person', personIsSelf: isSessionUser(token, target.id) },
      }),
    });
  }

  function handleRemove() {
    if (!removal || unassignRole.isPending) return;
    const { person: target } = removal;
    const emptiesPage = records.length === 1 && shownPage > 1;
    unassignRole.mutate(
      { userId: target.id, roleId: role.id },
      {
        onSuccess: () => {
          setRemoval(null);
          onStatus({ kind: 'person-removed', name: personName(target), usedByCashiers });
          if (emptiesPage) onPageChange(shownPage - 1);
        },
        onError: refetchAfterConflict,
      },
    );
  }

  return (
    <>
      <RolePeopleTab
        canAssign={canAssign}
        canOpenUsers={canOpenUsers(can)}
        canRemove={(target) => can('delete', sessionRelationTo(token, target.id), 'Roles', '*')}
        canRemoveAny={canRemoveAny}
        lacksGrants={grantsSessionLacks(rows, can).length > 0}
        onAssign={() => {
          assignRole.reset();
          setSearchText('');
          setPerson(null);
          setAssignOpen(true);
        }}
        onPageChange={onPageChange}
        onRemove={openRemoval}
        onRetry={() => void people.refetch()}
        page={shownPage}
        people={records}
        role={role}
        state={state}
        totalCount={people.data?._pagination.count ?? 0}
      />

      <AssignPersonDialog
        choices={personChoices(found.data?.records ?? [], holders.data?.records ?? [], (userId) =>
          can('create', sessionRelationTo(token, userId), 'Roles', '*'),
        )}
        error={assignRole.error ? personChangeError(assignRole.error) : null}
        givesFullControl={managesRoles(rows)}
        onOpenChange={setAssignOpen}
        onPersonChange={(next) => {
          assignRole.reset();
          setPerson(next);
        }}
        onRetrySearch={() => {
          void found.refetch();
          void holders.refetch();
        }}
        onSearchTextChange={setSearchText}
        onSubmit={handleAssign}
        open={assignOpen}
        pending={assignRole.isPending}
        person={person}
        roleName={role.name}
        searchStatus={personSearchStatus(query, [found, holders])}
        searchText={searchText}
      />

      <RemovePersonDialog
        error={unassignRole.error ? personChangeError(unassignRole.error) : null}
        lockout={removal?.lockout ?? null}
        onCancel={() => setRemoval(null)}
        onConfirm={handleRemove}
        pending={unassignRole.isPending}
        personName={removal ? personName(removal.person) : null}
        roleName={role.name}
      />
    </>
  );
}
