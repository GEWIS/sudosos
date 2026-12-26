import { ROLE_PEOPLE_PAGE_SIZE, type RoleResponse } from '@sudosos/api';
import { Badge, Button, type ColumnDef } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Trash2, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { ROW_LINK_CLASS, TableCard, type TableCardState } from '../../../lib/TableCard';
import {
  isAccountType,
  personName,
  personNumber,
  takesManualAssignments,
  type RolePerson,
} from '../hooks/people.pure';

export type RolePeopleState = TableCardState;

export interface RolePeopleTabProps {
  role: Pick<RoleResponse, 'id' | 'name' | 'systemDefault' | 'ldapGroup'>;
  state: RolePeopleState;
  people: readonly RolePerson[];
  totalCount: number;
  page: number;
  canOpenUsers: boolean;
  canAssign: boolean;
  lacksGrants: boolean;
  canRemove: (person: RolePerson) => boolean;
  canRemoveAny?: boolean;
  onAssign: () => void;
  onRemove: (person: RolePerson) => void;
  onPageChange: (page: number) => void;
  onRetry: () => void;
}

const SKELETON_ROWS = 3;
const UNKNOWN_ROLE = { id: 0, name: '', systemDefault: true } as const;

function ignore() {}

export function RolePeopleSkeleton() {
  return (
    <RolePeopleTab
      canAssign={false}
      canOpenUsers={false}
      canRemove={() => false}
      lacksGrants={false}
      onAssign={ignore}
      onPageChange={ignore}
      onRemove={ignore}
      onRetry={ignore}
      page={1}
      people={[]}
      role={UNKNOWN_ROLE}
      state="loading"
      totalCount={0}
    />
  );
}

export function RolePeopleTab({
  role,
  state,
  people,
  totalCount,
  page,
  canOpenUsers,
  canAssign,
  lacksGrants,
  canRemove,
  canRemoveAny = false,
  onAssign,
  onRemove,
  onPageChange,
  onRetry,
}: RolePeopleTabProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const editable = takesManualAssignments(role);
  const withRemove =
    editable && (state === 'loading' ? canRemoveAny : people.some(canRemove));
  const personLinkState = breadcrumbLinkState([
    { label: t('title'), to: '/access-control' },
    {
      label: role.name,
      to: '/access-control/roles/$roleId',
      params: { roleId: String(role.id) },
      search: { tab: 'people', ...(page > 1 ? { page: String(page) } : {}) },
    },
  ]);

  const columns: ColumnDef<RolePerson>[] = [
    {
      id: 'name',
      header: t('people.columns.name'),
      cell: ({ row }) => {
        const person = row.original;
        const name = personName(person);
        return (
          <div className="flex items-center gap-2 whitespace-nowrap">
            {canOpenUsers ? (
              <Link
                className={ROW_LINK_CLASS}
                params={{ userId: String(person.id) }}
                state={personLinkState}
                to="/users/$userId"
              >
                {name}
              </Link>
            ) : (
              <span className="font-medium">{name}</span>
            )}
            {person.active ? null : <Badge variant="neutral">{t('people.inactive')}</Badge>}
          </div>
        );
      },
    },
    {
      id: 'type',
      header: t('people.columns.type'),
      cell: ({ row }) => (
        <Badge variant="neutral">
          {isAccountType(row.original.type)
            ? t(`people.types.${row.original.type}`)
            : row.original.type}
        </Badge>
      ),
    },
    {
      id: 'number',
      header: t('people.columns.number'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {personNumber(row.original)}
        </span>
      ),
    },
    ...(withRemove
      ? [
          {
            id: 'actions',
            header: () => <span className="sr-only">{t('actions.remove')}</span>,
            cell: ({ row }) => {
              const person = row.original;
              if (!canRemove(person)) return null;
              const name = personName(person);
              return (
                <Button
                  aria-label={t('people.removeLabel', { name })}
                  onClick={() => onRemove(person)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Trash2 aria-hidden="true" className="size-3.5 text-destructive" />
                  {t('actions.remove')}
                </Button>
              );
            },
          } satisfies ColumnDef<RolePerson>,
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm text-muted-foreground">{t('people.note')}</p>
        {editable && canAssign ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {lacksGrants ? (
              <p className="text-sm text-muted-foreground">{t('errors.escalation')}</p>
            ) : null}
            <Button disabled={lacksGrants} onClick={onAssign} type="button">
              <UserPlus aria-hidden="true" className="size-4" />
              {t('actions.assignPerson')}
            </Button>
          </div>
        ) : null}
      </div>

      <TableCard
        columnClassNames={{ type: 'w-1/4', actions: 'w-px text-right' }}
        columns={columns}
        data-testid="role-people-card"
        empty={{ title: t('people.empty') }}
        errorMessage={t('people.loadError')}
        onRetry={onRetry}
        pagination={{
          page,
          pageSize: ROLE_PEOPLE_PAGE_SIZE,
          totalCount,
          onPageChange,
        }}
        rows={people}
        skeletonClassNames={{
          name: 'w-40',
          type: 'w-20 rounded-full',
          number: 'w-14',
          actions: 'w-20',
        }}
        skeletonRows={SKELETON_ROWS}
        state={state}
        tallRows={withRemove}
      />
    </div>
  );
}
