import type { BaseTransactionResponse } from '@sudosos/api';
import {
  Badge,
  Card,
  CardContent,
  Input,
  Label,
  Money,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { AccountPicker } from '../../../lib/AccountPicker';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { DateRangeFields } from '../../../lib/DateRangeFields';
import { formatDateTime, searchRecord, userFullName } from '../../../lib/format.pure';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
  hasActiveTransactionFilters,
  toTransactionsTransfersSearchParams,
  type TransactionsTransfersSearch,
} from '../hooks/searchParams.pure';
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
      <Label className="whitespace-nowrap" htmlFor={id} id={`${id}-label`}>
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
  const filtersActive = hasActiveTransactionFilters(search);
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
          className={ROW_LINK_CLASS}
          params={{ transactionId: String(row.original.id) }}
          state={rowLinkState}
          to="/transactions-transfers/transactions/$transactionId"
        >
          <span data-proof-mask="compact">#{row.original.id}</span>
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
      header: shareMode ? t('transactions.columns.share') : t('transactions.columns.amount'),
      cell: ({ row }) => (
        <Money
          cents={row.original.value.amount}
          className="whitespace-nowrap font-medium"
          locale={i18n.language}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <Card className="shrink-0" data-testid="transactions-filters-card">
        <CardContent className="p-4">
          <div
            className="grid grid-cols-2 items-end gap-x-2 gap-y-3 lg:grid-cols-3 xl:grid-cols-5"
            data-testid="transactions-filters-row"
          >
            <DateRangeFields
              keyPrefix="transactions-transfers.filters"
              onChange={(patch) => onSearchChange({ ...patch, page: 1 })}
              since={search.since}
              until={search.until}
            />

            {canListUsers ? (
              <AccountPicker
                keyPrefix="transactions-transfers"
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
                <Label className="whitespace-nowrap" htmlFor={`${id}-organ`} id={`${id}-organ-label`}>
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
                keyPrefix="transactions-transfers"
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
                keyPrefix="transactions-transfers"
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
              <Label className="whitespace-nowrap" htmlFor={`${id}-number`}>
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
            <ClearFiltersButton
              className="col-start-2 justify-self-end lg:col-start-3 xl:col-start-5"
              disabled={!filtersActive}
              onClick={onClearFilters}
            >
              {t('actions.clearFilters')}
            </ClearFiltersButton>
          </div>
        </CardContent>
      </Card>

      {shareMode ? (
        <p className="shrink-0 text-sm text-muted-foreground" data-testid="transactions-share-note">
          {t('transactions.shareNote')}
        </p>
      ) : null}

      <TableCard
        columnClassNames={{ amount: 'text-right' }}
        columns={columns}
        data-testid="transactions-table-card"
        empty={{
          title: t(filtersActive ? 'transactions.noMatchesTitle' : 'transactions.emptyTitle'),
          description: t(
            filtersActive ? 'transactions.noMatchesDescription' : 'transactions.emptyDescription',
          ),
          action: filtersActive ? (
            <ClearFiltersButton onClick={onClearFilters}>{t('actions.clearFilters')}</ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={t('transactions.loadError')}
        isRowClickable={() => Boolean(onSelectTransaction)}
        onRetry={onRetry}
        onRowClick={(row) => onSelectTransaction?.(row.id)}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        rows={transactions}
        skeletonClassNames={{
          date: 'w-24',
          number: 'w-12',
          buyer: 'w-32',
          cashier: 'w-28',
          pointOfSale: 'w-28',
          amount: 'w-16',
        }}
        state={state}
      />
    </div>
  );
}
