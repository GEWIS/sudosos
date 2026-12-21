import { useOrganMembers, USERS_PAGE_SIZE, type UserResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  DataTable,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { formatUserFullName, formatUserIdentifier } from '../hooks/users.pure';

export interface OrganMembersTabProps {
  organId: number;
  page: number;
  canSeeEmail: boolean;
  onChangePage: (page: number) => void;
  memberLinkTrail?: readonly BreadcrumbCrumb[];
}

const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

export function OrganMembersTab({
  organId,
  page,
  canSeeEmail,
  onChangePage,
  memberLinkTrail,
}: OrganMembersTabProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isPending, isError, refetch } = useOrganMembers(organId, page);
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
            className="font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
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
          <span className="text-muted-foreground">{row.original.email ?? ''}</span>
        ),
      });
    }

    base.push({
      id: 'status',
      header: t('users.table.status'),
      cell: ({ row }) => (
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {row.original.deleted ? (
              <Badge variant="destructive">{t('users.status.deleted')}</Badge>
            ) : (
              <Badge variant={row.original.active ? 'success' : 'neutral'}>
                {row.original.active ? t('users.status.active') : t('users.status.inactive')}
              </Badge>
            )}
          </div>
          {row.original.deleted ? null : (
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground/50 transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
            />
          )}
        </div>
      ),
    });

    return base;
  }, [canSeeEmail, linkState, t]);

  const records = data?.records ?? [];
  const totalCount = data?._pagination.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / USERS_PAGE_SIZE));

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border/60 py-4">
        <CardTitle>{t('users.members.title')}</CardTitle>
        <CardDescription>{t('users.members.syncNote')}</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {isPending ? (
          <div aria-busy="true" className="grid gap-3 p-6">
            {SKELETON_ROWS.map((row) => (
              <div className="flex items-center justify-between gap-4 py-1.5" key={row}>
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-16" />
                {canSeeEmail ? <Skeleton className="h-4 w-48" /> : null}
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="p-6">
            <Alert variant="destructive">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t('users.members.loadError')}</span>
                <Button onClick={() => void refetch()} size="sm" variant="outline">
                  {t('users.actions.retry')}
                </Button>
              </div>
            </Alert>
          </div>
        ) : (
          <DataTable
            className="rounded-none border-0"
            columns={columns}
            data={records}
            emptyMessage={t('users.members.empty')}
            isRowClickable={(member) => !member.deleted}
            onRowClick={(member) => {
              void navigate({
                to: '/users/$userId',
                params: { userId: String(member.id) },
                state: linkState,
              });
            }}
          />
        )}
      </CardContent>
      {data && (records.length > 0 || page > 1) ? (
        <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 py-3">
          <p className="text-sm tabular-nums text-muted-foreground">
            {t('users.table.pageSummary', { page, totalPages, count: totalCount })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              disabled={page <= 1}
              onClick={() => onChangePage(page - 1)}
              size="sm"
              variant="outline"
            >
              {t('users.actions.previous')}
            </Button>
            <Button
              disabled={page >= totalPages}
              onClick={() => onChangePage(page + 1)}
              size="sm"
              variant="outline"
            >
              {t('users.actions.next')}
            </Button>
          </div>
        </CardFooter>
      ) : null}
    </Card>
  );
}
