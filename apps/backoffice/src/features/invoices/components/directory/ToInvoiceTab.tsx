import type { BalanceResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  DataTable,
  Money,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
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

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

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
            className="block max-w-64 truncate font-medium text-foreground underline-offset-4 group-hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
      header: () => <span className="block text-right">{t('invoices.todo.balance')}</span>,
      cell: ({ row }) => (
        <span className="block whitespace-nowrap text-right">
          <Money cents={row.original.amount.amount} />
        </span>
      ),
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">{t('invoices.todo.actions')}</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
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
        </div>
      ),
    },
  ];

  const skeletonColumns = [
    { key: 'account', label: t('invoices.todo.account'), width: 'w-40', right: false },
    { key: 'lastPurchase', label: t('invoices.todo.lastPurchase'), width: 'w-24', right: false },
    { key: 'balance', label: t('invoices.todo.balance'), width: 'ml-auto w-20', right: true },
    { key: 'actions', label: t('invoices.todo.actions'), width: 'ml-auto w-28', right: true },
  ];

  return (
    <Card
      className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
      data-testid="to-invoice-card"
    >
      <CardContent className="flex flex-col p-0 lg:min-h-0 lg:flex-1">
        <p className="shrink-0 border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
          {t('invoices.todo.note')}
        </p>
        <div className="min-h-0 overflow-auto lg:flex-1">
          {state === 'loading' ? (
            <div aria-busy="true" className="w-full" data-testid="to-invoice-loading-table">
              <table className="w-full caption-bottom text-sm">
                <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                  <tr>
                    {skeletonColumns.map((column) => (
                      <th
                        className={`h-9 whitespace-nowrap px-4 align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground ${column.right ? 'text-right' : 'text-left'}`}
                        key={column.key}
                      >
                        {column.key === 'actions' ? (
                          <span className="sr-only">{column.label}</span>
                        ) : (
                          column.label
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {SKELETON_ROWS.map((rowIndex) => (
                    <tr key={rowIndex}>
                      {skeletonColumns.map((column) => (
                        <td className="px-4 py-2.5 align-middle" key={column.key}>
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
              data-testid="to-invoice-error-state"
            >
              <Alert className="w-full" variant="destructive">
                {t('invoices.todo.loadError')}
              </Alert>
              <Button onClick={onRetry} type="button" variant="outline">
                {t('invoices.actions.retry')}
              </Button>
            </div>
          ) : (
            <DataTable
              className="overflow-visible rounded-none border-0"
              columns={columns}
              data={accounts as BalanceResponse[]}
              dense
              emptyMessage={t('invoices.todo.empty')}
              onRowClick={(account) => onCreateInvoice(account.id)}
              stickyHeader
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
