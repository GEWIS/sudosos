import { POS_TRANSACTIONS_PAGE_SIZE, type BaseTransactionResponse } from '@sudosos/api';
import {
  Card,
  DataTable,
  EmptyState,
  Money,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight, CreditCard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { formatPosDateTime, personName, type PosListState } from '../hooks/pos.pure';
import { LoadFailed } from './LoadFailed';
import { TablePagination } from './TablePagination';

export interface PosTransactionsTabProps {
  state: PosListState;
  transactions: readonly BaseTransactionResponse[];
  totalCount: number;
  page: number;
  tillUserId: number;
  canOpenUsers: boolean;
  trail: readonly BreadcrumbCrumb[];
  onOpen: (transactionId: number) => void;
  onPageChange: (page: number) => void;
  onRetry: () => void;
}

const SKELETON_ROWS = Array.from({ length: 5 }, (_, id) => ({ id }));
const TABLE = 'overflow-visible rounded-none border-0';

export function PosTransactionsTab({
  state,
  transactions,
  totalCount,
  page,
  tillUserId,
  canOpenUsers,
  trail,
  onOpen,
  onPageChange,
  onRetry,
}: PosTransactionsTabProps) {
  const { t, i18n } = useTranslation();
  const headers = {
    date: t('points-of-sale.transactions.columns.date'),
    buyer: t('points-of-sale.transactions.columns.buyer'),
    total: () => (
      <span className="block text-right">{t('points-of-sale.transactions.columns.total')}</span>
    ),
  };

  const columns: ColumnDef<BaseTransactionResponse>[] = [
    {
      id: 'date',
      header: headers.date,
      cell: ({ row }) => (
        <button
          className="cursor-pointer rounded-sm whitespace-nowrap tabular-nums text-muted-foreground transition-colors duration-100 group-hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
          onClick={() => onOpen(row.original.id)}
          type="button"
        >
          <span className="sr-only">
            {t('points-of-sale.transactions.open', { id: row.original.id })}{' '}
          </span>
          {row.original.createdAt ? (
            <time dateTime={row.original.createdAt}>
              {formatPosDateTime(row.original.createdAt, i18n.language)}
            </time>
          ) : null}
        </button>
      ),
    },
    {
      id: 'buyer',
      header: headers.buyer,
      cell: ({ row }) => {
        const { from, paidByTerminal } = row.original;
        if (paidByTerminal) {
          return (
            <span className="flex items-center gap-2 text-muted-foreground">
              <CreditCard aria-hidden="true" className="size-4 shrink-0" />
              {t('points-of-sale.transactions.cardTerminal')}
            </span>
          );
        }
        if (!canOpenUsers || from.id === tillUserId) return personName(from);
        return (
          <Link
            className="font-medium underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            params={{ userId: String(from.id) }}
            state={breadcrumbLinkState(trail)}
            to="/users/$userId"
          >
            {personName(from)}
          </Link>
        );
      },
    },
    {
      id: 'total',
      header: headers.total,
      cell: ({ row }) => (
        <span className="flex items-center justify-end gap-2">
          <Money cents={row.original.value.amount} locale={i18n.language} />
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-colors duration-100 group-hover:text-foreground motion-reduce:transition-none"
          />
        </span>
      ),
    },
  ];

  const skeletonColumns: ColumnDef<{ id: number }>[] = [
    { id: 'date', header: headers.date, cell: () => <Skeleton className="h-5 w-36" /> },
    { id: 'buyer', header: headers.buyer, cell: () => <Skeleton className="h-5 w-32" /> },
    { id: 'total', header: headers.total, cell: () => <Skeleton className="mr-6 ml-auto h-5 w-16" /> },
  ];

  return (
    <Card
      className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
      data-testid="pos-transactions"
    >
      <div
        aria-busy={state === 'loading' || undefined}
        className="relative min-h-0 overflow-auto lg:flex-1"
        data-testid="pos-transactions-rows"
      >
        {state === 'error' ? (
          <div className="p-6">
            <LoadFailed onRetry={onRetry} title={t('points-of-sale.transactions.errorTitle')} />
          </div>
        ) : state === 'loading' ? (
          <DataTable
            className={TABLE}
            columns={skeletonColumns}
            data={SKELETON_ROWS}
            dense
            stickyHeader
          />
        ) : transactions.length === 0 ? (
          <div className="flex h-full min-h-56 items-center justify-center p-6">
            <EmptyState
              description={t('points-of-sale.transactions.emptyDescription')}
              title={t('points-of-sale.transactions.emptyTitle')}
            />
          </div>
        ) : (
          <DataTable
            className={TABLE}
            columns={columns}
            data={[...transactions]}
            dense
            onRowClick={(transaction) => onOpen(transaction.id)}
            stickyHeader
          />
        )}
      </div>
      {state !== 'error' && (state === 'loading' || totalCount > 0) ? (
        <TablePagination
          loaded={state === 'loaded'}
          onPageChange={onPageChange}
          page={page}
          pageSize={POS_TRANSACTIONS_PAGE_SIZE}
          totalCount={totalCount}
        />
      ) : null}
    </Card>
  );
}
