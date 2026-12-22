import type { UserResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  Input,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { buildPaginationItems } from '../../../lib/pagination.pure';
import {
  formatUserFullName,
  formatUserIdentifier,
  hasActiveDirectoryFilters,
  isDirectoryType,
  isLocalUserType,
  USER_DIRECTORY_TYPES,
  USER_PAGE_SIZES,
  type UserAgeFilter,
  type UserDirectoryType,
  type UserPageSize,
  type UsersDirectorySearch,
  type UserStatusFilter,
} from '../hooks/users.pure';

export type UsersDirectoryState = 'loading' | 'error' | 'loaded';

export interface UsersDirectoryContentProps {
  state: UsersDirectoryState;
  users: readonly UserResponse[];
  totalCount: number;
  search: UsersDirectorySearch;
  canCreate: boolean;
  canList: boolean;
  canSeeEmail: boolean;
  activationWarning?: boolean;
  onSearchChange: (patch: Partial<UsersDirectorySearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onOpenCreate: () => void;
  onSelectUser?: (userId: number) => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

function formatExpiryDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function UsersDirectoryContent({
  state,
  users,
  totalCount,
  search,
  canCreate,
  canList,
  canSeeEmail,
  activationWarning = false,
  onSearchChange,
  onClearFilters,
  onRetry,
  onOpenCreate,
  onSelectUser,
}: UsersDirectoryContentProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const paginationItems = buildPaginationItems(search.page, totalPages);
  const showClear = hasActiveDirectoryFilters(search);

  function renderTypeLabel(userType: string): string {
    return isDirectoryType(userType) ? t(`users.types.${userType}`) : userType;
  }

  const columns: ColumnDef<UserResponse>[] = [
    {
      id: 'name',
      header: t('users.table.name'),
      cell: ({ row }) => {
        const user = row.original;
        const fullName = formatUserFullName(user);
        return (
          <Link
            className={
              user.deleted
                ? 'font-medium text-muted-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none'
                : 'font-medium text-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none'
            }
            onClick={(event) => {
              if (!onSelectUser) return;
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
              ) {
                return;
              }
              event.preventDefault();
              onSelectUser(user.id);
            }}
            params={{ userId: String(user.id) }}
            state={breadcrumbLinkState([{ label: t('users.actions.backToUsers'), to: '/users' }])}
            to="/users/$userId"
          >
            {fullName}
          </Link>
        );
      },
    },
    {
      id: 'type',
      header: t('users.table.type'),
      cell: ({ row }) => (
        <Badge variant={row.original.type === 'VOUCHER' ? 'warning' : 'neutral'}>
          {renderTypeLabel(row.original.type)}
        </Badge>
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
    ...(canSeeEmail
      ? [
          {
            id: 'email',
            header: t('users.table.email'),
            cell: ({ row }: { row: { original: UserResponse } }) => (
              <span className="text-muted-foreground">{row.original.email || ''}</span>
            ),
          } satisfies ColumnDef<UserResponse>,
        ]
      : []),
    {
      id: 'status',
      header: t('users.table.status'),
      cell: ({ row }) => {
        const user = row.original;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {user.deleted ? (
              <Badge variant="destructive">{t('users.status.deleted')}</Badge>
            ) : user.active ? (
              <Badge variant="success">{t('users.status.active')}</Badge>
            ) : (
              <Badge variant="neutral">{t('users.status.inactive')}</Badge>
            )}
            {user.acceptedToS === 'NOT_ACCEPTED' ? (
              <Badge variant="warning">{t('users.status.tosPending')}</Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      id: 'expiry',
      header: t('users.table.expiry'),
      cell: ({ row }) => {
        const user = row.original;
        const expiryLabel =
          isLocalUserType(user.type) && user.expiryDate
            ? formatExpiryDate(user.expiryDate, i18n.language)
            : '';
        const clickable = Boolean(onSelectUser);
        if (!expiryLabel && !clickable) {
          return null;
        }
        return (
          <div className="flex items-center justify-between gap-2">
            <span className="whitespace-nowrap tabular-nums text-muted-foreground">
              {expiryLabel && user.expiryDate ? (
                <time className="inline-block min-w-[6.5rem]" dateTime={user.expiryDate}>
                  {expiryLabel}
                </time>
              ) : (
                expiryLabel
              )}
            </span>
            {clickable ? (
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground/50 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
              />
            ) : null}
          </div>
        );
      },
    },
  ];

  const skeletonColumns = [
    { key: 'name', label: t('users.table.name'), width: 'w-40' },
    { key: 'type', label: t('users.table.type'), width: 'w-24' },
    { key: 'identifier', label: t('users.table.identifier'), width: 'w-14' },
    ...(canSeeEmail ? [{ key: 'email', label: t('users.table.email'), width: 'w-44' }] : []),
    { key: 'status', label: t('users.table.status'), width: 'w-20' },
    { key: 'expiry', label: t('users.table.expiry'), width: 'w-24' },
  ];

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-viewport-fit={canList ? '' : undefined}
    >
      <PageHeader
        actions={
          canCreate && canList ? (
            <Button onClick={onOpenCreate} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('users.actions.newAccount')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('users.title')}
      />

      {activationWarning ? (
        <Alert className="shrink-0" variant="warning">
          {t('users.create.activationWarning')}
        </Alert>
      ) : null}

      {!canList && canCreate ? (
        <Card data-testid="users-create-only-card">
          <CardHeader>
            <CardTitle>{t('users.table.createOnlyTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-4">
            <p className="text-sm text-muted-foreground">{t('users.table.createOnlyBody')}</p>
            <Button onClick={onOpenCreate} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('users.actions.newAccount')}
            </Button>
          </CardContent>
        </Card>
      ) : canList ? (
        <>
          <Card className="shrink-0" data-testid="users-filters-card">
            <CardContent className="p-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
                <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
                  <Label htmlFor={`${id}-search`}>{t('users.filters.searchLabel')}</Label>
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      className="pl-9"
                      id={`${id}-search`}
                      onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                      placeholder={t('users.filters.searchPlaceholder')}
                      type="search"
                      value={search.q}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-type`} id={`${id}-type-label`}>
                    {t('users.filters.typeLabel')}
                  </Label>
                  <Select
                    onValueChange={(value) =>
                      onSearchChange({
                        type: value === 'all' ? '' : (value as UserDirectoryType),
                        page: 1,
                      })
                    }
                    value={search.type || 'all'}
                  >
                    <SelectTrigger aria-labelledby={`${id}-type-label`} id={`${id}-type`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('users.filters.typeAll')}</SelectItem>
                      {USER_DIRECTORY_TYPES.map((typeOption) => (
                        <SelectItem key={typeOption} value={typeOption}>
                          {t(`users.types.${typeOption}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-status`} id={`${id}-status-label`}>
                    {t('users.filters.statusLabel')}
                  </Label>
                  <Select
                    onValueChange={(value) =>
                      onSearchChange({ status: value as UserStatusFilter, page: 1 })
                    }
                    value={search.status}
                  >
                    <SelectTrigger aria-labelledby={`${id}-status-label`} id={`${id}-status`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('users.filters.statusAll')}</SelectItem>
                      <SelectItem value="active">{t('users.filters.statusActive')}</SelectItem>
                      <SelectItem value="inactive">{t('users.filters.statusInactive')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-age`} id={`${id}-age-label`}>
                    {t('users.filters.ageLabel')}
                  </Label>
                  <Select
                    onValueChange={(value) =>
                      onSearchChange({ ofAge: value as UserAgeFilter, page: 1 })
                    }
                    value={search.ofAge}
                  >
                    <SelectTrigger aria-labelledby={`${id}-age-label`} id={`${id}-age`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('users.filters.ageAll')}</SelectItem>
                      <SelectItem value="true">{t('users.filters.ageOfAge')}</SelectItem>
                      <SelectItem value="false">{t('users.filters.ageUnderage')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex h-10 items-center justify-between gap-3 sm:col-span-2 lg:col-span-1 lg:justify-end lg:border-l lg:border-border/70 lg:pl-4">
                  <div className="flex shrink-0 items-center gap-2.5">
                    <Switch
                      checked={search.deleted}
                      id={`${id}-deleted`}
                      onCheckedChange={(checked) => onSearchChange({ deleted: checked, page: 1 })}
                    />
                    <Label
                      className="cursor-pointer whitespace-nowrap font-normal"
                      htmlFor={`${id}-deleted`}
                    >
                      {t('users.filters.deletedOnly')}
                    </Label>
                  </div>
                  <Button
                    className={
                      showClear
                        ? 'shrink-0 whitespace-nowrap'
                        : 'shrink-0 whitespace-nowrap border border-transparent'
                    }
                    disabled={!showClear}
                    onClick={onClearFilters}
                    size="sm"
                    type="button"
                    variant={showClear ? 'outline' : 'ghost'}
                  >
                    {t('users.actions.clearFilters')}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card
            className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
            data-testid="users-directory-card"
          >
            <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
              <div className="min-h-0 overflow-auto lg:flex-1">
                {state === 'loading' ? (
                  <div
                    aria-busy="true"
                    className="w-full"
                    data-testid="users-loading-table"
                  >
                    <table className="w-full caption-bottom text-sm">
                      <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                        <tr>
                          {skeletonColumns.map((column) => (
                            <th
                              key={column.key}
                              className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground"
                            >
                              {column.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-card">
                        {SKELETON_ROWS.map((rowIndex) => (
                          <tr key={rowIndex}>
                            {skeletonColumns.map((column) => (
                              <td key={column.key} className="px-4 py-2.5 align-middle">
                                <Skeleton className={`h-5 ${column.width}`} />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : state === 'error' ? (
                  <div
                    className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6"
                    data-testid="users-error-state"
                  >
                    <Alert className="w-full" variant="destructive">
                      {t('users.table.loadError')}
                    </Alert>
                    <Button onClick={onRetry} type="button" variant="outline">
                      {t('users.actions.retry')}
                    </Button>
                  </div>
                ) : (
                  <DataTable
                    className="overflow-visible rounded-none border-0"
                    columns={columns}
                    data={users as UserResponse[]}
                    dense
                    emptyMessage={t('users.table.empty')}
                    onRowClick={onSelectUser ? (user) => onSelectUser(user.id) : undefined}
                    stickyHeader
                  />
                )}
              </div>

              <div
                className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3"
                data-testid="users-pagination"
              >
                <div className="flex flex-wrap items-center gap-4">
                  {state === 'loading' ? (
                    <Skeleton className="h-5 w-48" />
                  ) : (
                    <p className="text-sm tabular-nums text-muted-foreground">
                      {t('users.table.pageSummary', {
                        page: search.page,
                        totalPages,
                        count: totalCount,
                      })}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <Label
                      className="text-sm font-normal whitespace-nowrap text-muted-foreground"
                      htmlFor={`${id}-page-size`}
                      id={`${id}-page-size-label`}
                    >
                      {t('users.table.pageSize')}
                    </Label>
                    <Select
                      onValueChange={(value) =>
                        onSearchChange({
                          pageSize: Number(value) as UserPageSize,
                          page: 1,
                        })
                      }
                      value={String(search.pageSize)}
                    >
                      <SelectTrigger
                        aria-labelledby={`${id}-page-size-label`}
                        className="h-8 w-[4.5rem] tabular-nums"
                        id={`${id}-page-size`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {USER_PAGE_SIZES.map((size) => (
                          <SelectItem key={size} value={String(size)}>
                            {size}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <nav
                  aria-label={t('users.table.paginationNav')}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <Button
                    className="tabular-nums hover:shadow-xs"
                    disabled={state !== 'loaded' || search.page <= 1}
                    onClick={() => onSearchChange({ page: search.page - 1 })}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t('users.actions.previous')}
                  </Button>
                  {state === 'loaded' && totalPages > 1
                    ? paginationItems.map((item, index) =>
                        item === 'ellipsis' ? (
                          <span
                            aria-hidden="true"
                            className="px-1.5 text-sm text-muted-foreground"
                            key={`ellipsis-${index}`}
                          >
                            ...
                          </span>
                        ) : (
                          <Button
                            aria-current={item === search.page ? 'page' : undefined}
                            aria-label={t('users.table.goToPage', { page: item })}
                            className="min-w-8 px-2 tabular-nums hover:shadow-xs"
                            key={item}
                            onClick={() => {
                              if (item !== search.page) {
                                onSearchChange({ page: item });
                              }
                            }}
                            size="sm"
                            type="button"
                            variant={item === search.page ? 'primary' : 'outline'}
                          >
                            {item}
                          </Button>
                        ),
                      )
                    : null}
                  <Button
                    className="tabular-nums hover:shadow-xs"
                    disabled={state !== 'loaded' || search.page >= totalPages}
                    onClick={() => onSearchChange({ page: search.page + 1 })}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t('users.actions.next')}
                  </Button>
                </nav>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
