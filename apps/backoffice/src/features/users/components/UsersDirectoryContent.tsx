import type { UserResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Input,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
  formatUserFullName,
  formatUserIdentifier,
  hasActiveDirectoryFilters,
  isDirectoryType,
  isLocalUserType,
  USER_DIRECTORY_TYPES,
  type UserAgeFilter,
  type UserDirectoryType,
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
              user.deleted ? cn(ROW_LINK_CLASS, 'text-muted-foreground') : ROW_LINK_CLASS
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
        <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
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
              <span
                className="block max-w-56 truncate text-muted-foreground"
                title={row.original.email || undefined}
              >
                {row.original.email || ''}
              </span>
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
          <div className="flex items-center gap-1.5 whitespace-nowrap">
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
        if (!expiryLabel || !user.expiryDate) {
          return null;
        }
        return (
          <time
            className="inline-block whitespace-nowrap tabular-nums text-muted-foreground"
            dateTime={user.expiryDate}
          >
            {expiryLabel}
          </time>
        );
      },
    },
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
                  <ClearFiltersButton disabled={!showClear} onClick={onClearFilters}>
                    {t('users.actions.clearFilters')}
                  </ClearFiltersButton>
                </div>
              </div>
            </CardContent>
          </Card>

          <TableCard
            columnClassNames={{
              name: 'whitespace-nowrap',
              type: 'whitespace-nowrap',
              status: 'whitespace-nowrap',
              expiry: 'whitespace-nowrap',
            }}
            columns={columns}
            data-testid="users-directory-card"
            empty={{
              title: t(showClear ? 'users.table.noMatches' : 'users.table.empty'),
              action: showClear ? (
                <ClearFiltersButton onClick={onClearFilters}>
                  {t('users.actions.clearFilters')}
                </ClearFiltersButton>
              ) : undefined,
            }}
            errorMessage={t('users.table.loadError')}
            onRetry={onRetry}
            onRowClick={onSelectUser ? (user) => onSelectUser(user.id) : undefined}
            pagination={{
              page: search.page,
              pageSize: search.pageSize,
              totalCount,
              onPageChange: (page) => onSearchChange({ page }),
              onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
            }}
            rows={users}
            skeletonClassNames={{
              name: 'w-40',
              type: 'w-24',
              identifier: 'w-14',
              email: 'w-44',
              status: 'w-20',
              expiry: 'w-24',
            }}
            skeletonRows={8}
            state={state}
          />
        </>
      ) : null}
    </div>
  );
}
