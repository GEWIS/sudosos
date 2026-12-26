import { POS_TRANSACTIONS_PAGE_SIZE, type BaseTransactionResponse } from '@sudosos/api';
import { Money, type ColumnDef } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { CreditCard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import { formatPosDateTime, personName, type PosListState } from '../hooks/pos.pure';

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
  const columns: ColumnDef<BaseTransactionResponse>[] = [
    {
      id: 'date',
      header: t('points-of-sale.transactions.columns.date'),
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
      header: t('points-of-sale.transactions.columns.buyer'),
      cell: ({ row }) => {
        const { from, paidByTerminal } = row.original;
        if (paidByTerminal) {
          return (
            <span className="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
              <CreditCard aria-hidden="true" className="size-4 shrink-0" />
              {t('points-of-sale.transactions.cardTerminal')}
            </span>
          );
        }
        if (!canOpenUsers || from.id === tillUserId) {
          return <span className="whitespace-nowrap">{personName(from)}</span>;
        }
        return (
          <Link
            className={`${ROW_LINK_CLASS} whitespace-nowrap`}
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
      header: t('points-of-sale.transactions.columns.total'),
      cell: ({ row }) => (
        <Money
          cents={row.original.value.amount}
          className="whitespace-nowrap"
          locale={i18n.language}
        />
      ),
    },
  ];

  return (
    <TableCard
      columnClassNames={{ total: 'text-right' }}
      columns={columns}
      data-testid="pos-transactions"
      empty={{
        title: t('points-of-sale.transactions.emptyTitle'),
        description: t('points-of-sale.transactions.emptyDescription'),
      }}
      errorMessage={`${t('points-of-sale.transactions.errorTitle')}. ${t('points-of-sale.detail.errorDescription')}`}
      onRetry={onRetry}
      onRowClick={(transaction) => onOpen(transaction.id)}
      pagination={{
        page,
        pageSize: POS_TRANSACTIONS_PAGE_SIZE,
        totalCount,
        onPageChange,
      }}
      rows={transactions}
      skeletonClassNames={{ date: 'w-36', buyer: 'w-32', total: 'w-16' }}
      skeletonRows={5}
      state={state}
    />
  );
}
