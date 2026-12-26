import type { BalanceResponse } from '@sudosos/api';
import { Button, cn, Money, type ColumnDef } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { ROW_LINK_CLASS, TableCard } from '../../../../lib/TableCard';
import { formatDate } from '../../hooks/days.pure';
import { recipientName } from '../../hooks/recipient.pure';

export type ToInvoiceState = 'loading' | 'error' | 'loaded';

export interface ToInvoiceTabProps {
  state: ToInvoiceState;
  accounts: readonly BalanceResponse[];
  canLookUpUsers: boolean;
  trail: readonly BreadcrumbCrumb[];
  onRetry: () => void;
  onCreateInvoice: (userId: number) => void;
}

export function ToInvoiceTab({
  state,
  accounts,
  canLookUpUsers,
  trail,
  onRetry,
  onCreateInvoice,
}: ToInvoiceTabProps) {
  const { t, i18n } = useTranslation();

  const columns: ColumnDef<BalanceResponse>[] = [
    {
      id: 'account',
      header: t('invoices.todo.account'),
      cell: ({ row }) => {
        const name = recipientName(row.original);
        if (!canLookUpUsers) {
          return (
            <span className="block max-w-64 truncate font-medium" title={name}>
              {name}
            </span>
          );
        }
        return (
          <Link
            className={cn('block max-w-64 truncate', ROW_LINK_CLASS)}
            onClick={(event) => event.stopPropagation()}
            params={{ userId: String(row.original.id) } as never}
            search={{ tab: 'invoicing' } as never}
            state={breadcrumbLinkState(trail)}
            title={name}
            to={'/users/$userId' as never}
          >
            {name}
          </Link>
        );
      },
    },
    {
      id: 'lastPurchase',
      header: t('invoices.todo.lastPurchase'),
      cell: ({ row }) =>
        row.original.lastTransactionDate ? (
          <time
            className="whitespace-nowrap tabular-nums text-muted-foreground"
            dateTime={row.original.lastTransactionDate}
          >
            {formatDate(row.original.lastTransactionDate, i18n.language)}
          </time>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    {
      id: 'balance',
      header: t('invoices.todo.balance'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          <Money cents={row.original.amount.amount} />
        </span>
      ),
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">{t('invoices.todo.actions')}</span>,
      cell: ({ row }) => (
        <Button
          onClick={(event) => {
            event.stopPropagation();
            onCreateInvoice(row.original.id);
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('invoices.todo.createInvoice')}
        </Button>
      ),
    },
  ];

  return (
    <TableCard
      columnClassNames={{ balance: 'text-right', actions: 'text-right' }}
      columns={columns}
      data-testid="to-invoice-card"
      empty={{ title: t('invoices.todo.empty') }}
      errorMessage={t('invoices.todo.loadError')}
      header={
        <p className="shrink-0 border-b border-border px-6 py-2.5 text-xs text-muted-foreground">
          {t('invoices.todo.note')}
        </p>
      }
      onRetry={onRetry}
      onRowClick={(account) => onCreateInvoice(account.id)}
      rows={accounts}
      skeletonClassNames={{
        account: 'w-40',
        lastPurchase: 'w-24',
        balance: 'w-20',
        actions: 'w-28',
      }}
      state={state}
      tallRows
    />
  );
}
