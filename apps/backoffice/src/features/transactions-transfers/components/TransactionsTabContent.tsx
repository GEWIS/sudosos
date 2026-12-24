import type { BaseTransactionResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Input,
  Label,
  Money,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  cn,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { DateRangePicker } from '../../../lib/DateRangePicker';
import { formatDateTime, searchRecord, userFullName } from '../hooks/format.pure';
import {
  hasActiveTransactionFilters,
  toTransactionsTransfersSearchParams,
  type TransactionsTransfersSearch,
} from '../hooks/searchParams.pure';
import { AccountPicker } from './AccountPicker';
import { BUYER_ACCOUNT_TYPES, TRANSFER_ACCOUNT_TYPES } from '../hooks/transferForm.pure';

export type TransactionsListState = 'loading' | 'error' | 'loaded';

export interface OrganOption {
  id: number;
  name: string;
}

export interface NamedOption {
  id: number;
  name: string;
}

export interface TransactionsTabContentProps {
  search: TransactionsTransfersSearch;
  state: TransactionsListState;
  transactions: readonly BaseTransactionResponse[];
  totalCount: number;
  canListUsers: boolean;
  canListPos: boolean;
  canListProducts: boolean;
  organMode: boolean;
  organs: readonly OrganOption[];
  selectedOrganId?: number;
  posOptions: readonly NamedOption[];
  productOptions: readonly NamedOption[];
  onSearchChange: (patch: Partial<TransactionsTransfersSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onSelectTransaction?: (id: number) => void;
}

const ALL_VALUE = '__all__';
const PAGE_SIZE = 25;
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

function SelectAll({
  label,
  value,
  options,
  onChange,
  allLabel,
  id,
}: {
  label: string;
  value: number | undefined;
  options: readonly NamedOption[];
  onChange: (id: number | undefined) => void;
  allLabel: string;
  id: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="whitespace-nowrap text-xs" htmlFor={id} id={`${id}-label`}>
        {label}
      </Label>
      <Select
        onValueChange={(next) => onChange(next === ALL_VALUE ? undefined : Number.parseInt(next, 10))}
        value={value !== undefined ? String(value) : ALL_VALUE}
      >
        <SelectTrigger aria-labelledby={`${id}-label`} id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_VALUE}>{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.id} value={String(option.id)}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function TransactionsTableSkeleton({ shareMode }: { shareMode: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const headers = [
    t('transactions.columns.date'),
    t('transactions.columns.number'),
    t('transactions.columns.buyer'),
    t('transactions.columns.cashier'),
    t('transactions.columns.pointOfSale'),
    shareMode ? t('transactions.columns.share') : t('transactions.columns.amount'),
  ];
  return (
    <div aria-busy="true" className="w-full overflow-x-auto" data-testid="transactions-loading-table">
      <table className="w-full caption-bottom text-sm">
        <thead className="border-b border-border bg-muted/50">
          <tr>
            {headers.map((header) => (
              <th className="h-9 px-4 text-left align-middle text-xs font-medium" key={header}>
                <span className="sr-only">{header}</span>
                <Skeleton aria-hidden="true" className="h-3 w-20" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {SKELETON_ROWS.map((row) => (
            <tr key={row}>
              {[0, 1, 2, 3, 4, 5].map((column) => (
                <td className="px-4 py-2.5" key={column}>
                  <Skeleton className="h-5 w-full max-w-28" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TransactionsTabContent({
  search,
  state,
  transactions,
  totalCount,
  canListUsers,
  canListPos,
  canListProducts,
  organMode,
  organs,
  selectedOrganId,
  posOptions,
  productOptions,
  onSearchChange,
  onClearFilters,
  onRetry,
  onSelectTransaction,
}: TransactionsTabContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const id = useId();
  const shareMode = organMode || search.seller !== undefined || search.product !== undefined;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rowLinkState = breadcrumbLinkState([
    {
      label: t('title'),
      to: '/transactions-transfers',
      search: searchRecord(toTransactionsTransfersSearchParams({ ...search, tab: 'transactions' })),
    },
  ]);

  const columns: ColumnDef<BaseTransactionResponse>[] = [
    {
      id: 'date',
      header: t('transactions.columns.date'),
      cell: ({ row }) => (
        <time className="whitespace-nowrap tabular-nums" dateTime={row.original.createdAt}>
          {formatDateTime(row.original.createdAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'number',
      header: t('transactions.columns.number'),
      cell: ({ row }) => (
        <Link
          className="font-medium text-accent-text underline-offset-4 hover:underline"
          params={{ transactionId: String(row.original.id) }}
          state={rowLinkState}
          to="/transactions-transfers/transactions/$transactionId"
        >
          #{row.original.id}
        </Link>
      ),
    },
    {
      id: 'buyer',
      header: t('transactions.columns.buyer'),
      cell: ({ row }) => <span className="whitespace-nowrap">{userFullName(row.original.from)}</span>,
    },
    {
      id: 'cashier',
      header: t('transactions.columns.cashier'),
      cell: ({ row }) => {
        const cashier = row.original.createdBy;
        if (!cashier || cashier.id === row.original.from.id) return null;
        return <span className="whitespace-nowrap">{userFullName(cashier)}</span>;
      },
    },
    {
      id: 'pointOfSale',
      header: t('transactions.columns.pointOfSale'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          {row.original.pointOfSale.name}
          {row.original.paidByTerminal ? (
            <Badge className="ml-2 px-2 py-0 text-[11px] leading-4" variant="warning">
              {t('transactions.cardBadge')}
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: 'amount',
      header: () => (
        <span className="block text-right">
          {shareMode ? t('transactions.columns.share') : t('transactions.columns.amount')}
        </span>
      ),
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Money cents={row.original.value.amount} className="whitespace-nowrap font-medium" locale={i18n.language} />
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <Card className="shrink-0" data-testid="transactions-filters-card">
        <CardContent className="p-3">
          <div className="flex items-end gap-2">
            <div
              className="grid min-w-0 flex-1 grid-cols-1 items-end gap-2 sm:grid-cols-2 lg:grid-cols-4"
              data-testid="transactions-filters-row"
            >
              <DateRangePicker
                className="sm:col-span-2"
                id={`${id}-period`}
                keyPrefix="transactions-transfers.filters"
                onChange={({ since, until }) => onSearchChange({ since, until, page: 1 })}
                since={search.since}
                until={search.until}
              />

              {canListUsers ? (
                <AccountPicker
                  allowedTypes={BUYER_ACCOUNT_TYPES}
                  className="min-w-0"
                  enabled={canListUsers}
                  key={`buyer-${search.buyer ?? 'none'}`}
                  label={t('filters.buyer')}
                  onChange={(buyer) => onSearchChange({ buyer, page: 1 })}
                  placeholder={t('filters.accountPlaceholder')}
                  value={search.buyer}
                />
              ) : null}

              {organMode ? (
                <div className="flex flex-col gap-1.5">
                  <Label className="whitespace-nowrap text-xs" htmlFor={`${id}-organ`} id={`${id}-organ-label`}>
                    {t('filters.organ')}
                  </Label>
                  <Select
                    onValueChange={(value) => onSearchChange({ organ: Number.parseInt(value, 10), page: 1 })}
                    value={selectedOrganId !== undefined ? String(selectedOrganId) : ''}
                  >
                    <SelectTrigger aria-labelledby={`${id}-organ-label`} id={`${id}-organ`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {organs.map((organ) => (
                        <SelectItem key={organ.id} value={String(organ.id)}>
                          {organ.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : canListUsers ? (
                <AccountPicker
                  allowedTypes={TRANSFER_ACCOUNT_TYPES}
                  className="min-w-0"
                  enabled={canListUsers}
                  key={`seller-${search.seller ?? 'none'}`}
                  label={t('filters.seller')}
                  onChange={(seller) => onSearchChange({ seller, page: 1 })}
                  placeholder={t('filters.accountPlaceholder')}
                  value={search.seller}
                />
              ) : null}

              {canListUsers ? (
                <AccountPicker
                  allowedTypes={TRANSFER_ACCOUNT_TYPES}
                  className="min-w-0"
                  enabled={canListUsers}
                  key={`cashier-${search.cashier ?? 'none'}`}
                  label={t('filters.cashier')}
                  onChange={(cashier) => onSearchChange({ cashier, page: 1 })}
                  placeholder={t('filters.accountPlaceholder')}
                  value={search.cashier}
                />
              ) : null}

              {canListPos ? (
                <SelectAll
                  allLabel={t('filters.allPointsOfSale')}
                  id={`${id}-pos`}
                  label={t('filters.pointOfSale')}
                  onChange={(pos) => onSearchChange({ pos, page: 1 })}
                  options={posOptions}
                  value={search.pos}
                />
              ) : null}

              {canListProducts ? (
                <SelectAll
                  allLabel={t('filters.allProducts')}
                  id={`${id}-product`}
                  label={t('filters.product')}
                  onChange={(product) => onSearchChange({ product, page: 1 })}
                  options={productOptions}
                  value={search.product}
                />
              ) : null}

              <div className="flex flex-col gap-1.5">
                <Label className="whitespace-nowrap text-xs" htmlFor={`${id}-number`}>
                  {t('filters.transactionNumber')}
                </Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    className="pl-9"
                    id={`${id}-number`}
                    min={1}
                    onChange={(event) => {
                      const raw = event.target.value.trim();
                      const parsed = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : undefined;
                      onSearchChange({ id: parsed && parsed > 0 ? parsed : undefined, page: 1 });
                    }}
                    placeholder={t('filters.transactionNumberPlaceholder')}
                    type="number"
                    value={search.id ?? ''}
                  />
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-end">
              <Button
                aria-hidden={!hasActiveTransactionFilters(search) || undefined}
                className={cn('whitespace-nowrap', !hasActiveTransactionFilters(search) && 'invisible')}
                disabled={!hasActiveTransactionFilters(search)}
                onClick={onClearFilters}
                tabIndex={hasActiveTransactionFilters(search) ? undefined : -1}
                variant="outline"
              >
                {t('actions.clearFilters')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {shareMode ? (
        <p className="shrink-0 text-sm text-muted-foreground" data-testid="transactions-share-note">
          {t('transactions.shareNote')}
        </p>
      ) : null}

      <Card className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1" data-testid="transactions-table-card">
        <CardContent className="flex flex-col p-0 lg:min-h-0 lg:flex-1">
          <div className="min-h-0 overflow-auto lg:flex-1" data-testid="transactions-table-body">
            {state === 'loading' ? (
              <TransactionsTableSkeleton shareMode={shareMode} />
            ) : state === 'error' ? (
              <Alert variant="destructive">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>{t('transactions.loadError')}</span>
                  <Button onClick={onRetry} size="sm" variant="outline">
                    {t('actions.retry')}
                  </Button>
                </div>
              </Alert>
            ) : transactions.length === 0 ? (
              <EmptyState description={t('transactions.emptyDescription')} title={t('transactions.emptyTitle')} />
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columns={columns}
                data={[...transactions]}
                dense
                isRowClickable={() => Boolean(onSelectTransaction)}
                onRowClick={(row) => onSelectTransaction?.(row.id)}
                stickyHeader
              />
            )}
          </div>
          {state === 'loaded' && transactions.length > 0 ? (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
              <p className="text-sm tabular-nums text-muted-foreground">
                {t('pagination.summary', {
                  from: (search.page - 1) * PAGE_SIZE + 1,
                  to: Math.min(totalCount, search.page * PAGE_SIZE),
                  total: totalCount,
                })}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  disabled={search.page <= 1}
                  onClick={() => onSearchChange({ page: search.page - 1 })}
                  size="sm"
                  variant="outline"
                >
                  {t('actions.previous')}
                </Button>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {t('pagination.pageOf', {
                    page: search.page,
                    pages: totalPages,
                  })}
                </span>
                <Button
                  disabled={search.page >= totalPages}
                  onClick={() => onSearchChange({ page: search.page + 1 })}
                  size="sm"
                  variant="outline"
                >
                  {t('actions.next')}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
