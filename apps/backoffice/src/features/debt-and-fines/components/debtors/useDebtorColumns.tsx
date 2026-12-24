import type { BalanceResponse } from '@sudosos/api';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { formatDate, formatUserName, unpaidFinesCents } from '../../hooks/debt.pure';
import { Amount } from '../shared/Amount';
import type { DebtColumn } from '../shared/DebtListCard';

export function useDebtorColumns(
  canOpenUser: boolean,
  trail: readonly BreadcrumbCrumb[],
): DebtColumn<BalanceResponse>[] {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  return [
    {
      id: 'name',
      header: t('debtors.table.name'),
      skeleton: 'w-36',
      sortValue: formatUserName,
      cell: (debtor) => {
        const name = formatUserName(debtor);
        return canOpenUser ? (
          <Link
            className="max-w-56 truncate font-medium underline-offset-4 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            params={{ userId: String(debtor.id) }}
            state={breadcrumbLinkState(trail)}
            title={name}
            to="/users/$userId"
          >
            {name}
          </Link>
        ) : (
          <span className="max-w-56 truncate font-medium" title={name}>
            {name}
          </span>
        );
      },
    },
    {
      id: 'type',
      header: t('debtors.table.type'),
      skeleton: 'w-20',
      sortValue: ({ type }) => t(`common.accountTypes.${type as 'MEMBER' | 'LOCAL_USER'}`),
      cell: ({ type }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {t(`common.accountTypes.${type as 'MEMBER' | 'LOCAL_USER'}`)}
        </span>
      ),
    },
    {
      id: 'balance',
      header: t('debtors.table.balance'),
      skeleton: 'w-16',
      sortValue: ({ amount }) => amount.amount,
      align: 'right',
      cell: ({ amount }) => <Amount cents={amount.amount} strong />,
    },
    {
      id: 'unpaidFines',
      header: t('debtors.table.unpaidFines'),
      skeleton: 'w-14',
      sortValue: unpaidFinesCents,
      firstSort: 'desc',
      align: 'right',
      cell: (debtor) => <Amount cents={unpaidFinesCents(debtor)} />,
    },
    {
      id: 'fineCount',
      header: t('debtors.table.fineCount'),
      skeleton: 'w-6',
      sortValue: ({ nrFines }) => nrFines,
      firstSort: 'desc',
      align: 'right',
      cell: ({ nrFines }) => nrFines || <span className="text-muted-foreground">-</span>,
    },
    {
      id: 'finedSince',
      header: t('debtors.table.finedSince'),
      skeleton: 'w-24',
      sortValue: ({ fineSince }) => fineSince,
      firstSort: 'desc',
      cell: ({ fineSince }) =>
        fineSince ? (
          <time
            className="whitespace-nowrap tabular-nums text-muted-foreground"
            dateTime={fineSince}
          >
            {formatDate(fineSince, i18n.language)}
          </time>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    {
      id: 'lastPurchase',
      header: t('debtors.table.lastPurchase'),
      skeleton: 'w-24',
      sortValue: ({ lastTransactionDate }) => lastTransactionDate,
      firstSort: 'desc',
      cell: ({ lastTransactionDate }) =>
        lastTransactionDate ? (
          <time
            className="whitespace-nowrap tabular-nums text-muted-foreground"
            dateTime={lastTransactionDate}
          >
            {formatDate(lastTransactionDate, i18n.language)}
          </time>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
  ];
}
