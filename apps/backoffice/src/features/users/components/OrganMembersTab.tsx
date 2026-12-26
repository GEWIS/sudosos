import { useOrganMembers, USERS_PAGE_SIZE, type UserResponse } from '@sudosos/api';
import {
  Badge,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import { formatUserFullName, formatUserIdentifier } from '../hooks/users.pure';

export interface OrganMembersTabProps {
  organId: number;
  page: number;
  canSeeEmail: boolean;
  onChangePage: (page: number) => void;
  memberLinkTrail?: readonly BreadcrumbCrumb[];
}

export function OrganMembersTab({
  organId,
  page,
  canSeeEmail,
  onChangePage,
  memberLinkTrail,
}: OrganMembersTabProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isError, refetch } = useOrganMembers(organId, page);
  const linkState = useMemo(
    () => (memberLinkTrail ? breadcrumbLinkState(memberLinkTrail) : undefined),
    [memberLinkTrail],
  );

  const columns = useMemo<ColumnDef<UserResponse>[]>(() => {
    const base: ColumnDef<UserResponse>[] = [
      {
        id: 'name',
        header: t('users.table.name'),
        cell: ({ row }) => (
          <Link
            className={
              row.original.deleted
                ? cn(ROW_LINK_CLASS, 'text-muted-foreground')
                : ROW_LINK_CLASS
            }
            params={{ userId: String(row.original.id) }}
            state={linkState}
            to="/users/$userId"
          >
            {formatUserFullName(row.original)}
          </Link>
        ),
      },
      {
        id: 'identifier',
        header: t('users.table.identifier'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
            {formatUserIdentifier(row.original)}
          </span>
        ),
      },
    ];

    if (canSeeEmail) {
      base.push({
        id: 'email',
        header: t('users.table.email'),
        cell: ({ row }) => (
          <span
            className="block max-w-56 truncate text-muted-foreground"
            title={row.original.email || undefined}
          >
            {row.original.email ?? ''}
          </span>
        ),
      });
    }

    base.push({
      id: 'status',
      header: t('users.table.status'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          {row.original.deleted ? (
            <Badge variant="destructive">{t('users.status.deleted')}</Badge>
          ) : (
            <Badge variant={row.original.active ? 'success' : 'neutral'}>
              {row.original.active ? t('users.status.active') : t('users.status.inactive')}
            </Badge>
          )}
        </div>
      ),
    });

    return base;
  }, [canSeeEmail, linkState, t]);

  const records = data?.records ?? [];
  const totalCount = data?._pagination.count ?? 0;
  const state = data ? 'loaded' : isError ? 'error' : 'loading';

  return (
    <TableCard
      columnClassNames={{
        name: 'whitespace-nowrap',
        status: 'whitespace-nowrap',
      }}
      columns={columns}
      empty={{ title: t('users.members.empty') }}
      errorMessage={t('users.members.loadError')}
      header={
        <CardHeader className="border-b border-border/60 py-4">
          <CardTitle>{t('users.members.title')}</CardTitle>
          <CardDescription>{t('users.members.syncNote')}</CardDescription>
        </CardHeader>
      }
      isRowClickable={(member) => !member.deleted}
      onRetry={() => void refetch()}
      onRowClick={(member) => {
        void navigate({
          to: '/users/$userId',
          params: { userId: String(member.id) },
          state: linkState,
        });
      }}
      pagination={{
        page,
        pageSize: USERS_PAGE_SIZE,
        totalCount,
        onPageChange: onChangePage,
      }}
      rows={records}
      skeletonClassNames={{
        name: 'w-40',
        identifier: 'w-14',
        email: 'w-44',
        status: 'w-20',
      }}
      skeletonRows={5}
      state={state}
    />
  );
}
