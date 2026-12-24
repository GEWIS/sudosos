import type { BalanceResponse } from '@sudosos/api';
import { Button, formatMoney } from '@sudosos/ui';
import { FileX2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { formatUserName, moneyLocale, sumCents } from '../../hooks/debt.pure';
import { useDebtorColumns } from '../debtors/useDebtorColumns';
import { DebtListCard, type DebtColumn, type DebtListState } from '../shared/DebtListCard';

const INACTIVE_DEBTORS_PAGE_SIZE = 10;
const COLUMN_IDS = ['name', 'type', 'lastPurchase', 'unpaidFines', 'balance'];

export interface InactiveDebtorsCardProps {
  state: DebtListState;
  debtors: readonly BalanceResponse[];
  page: number;
  sort: string | undefined;
  onSortChange: (sort: string) => void;
  ownUserId: number | undefined;
  canOpenUser: boolean;
  canWriteOff: boolean;
  trail: readonly BreadcrumbCrumb[];
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onWriteOff: (debtor: BalanceResponse) => void;
}

export function InactiveDebtorsCard({
  state,
  debtors,
  page,
  sort,
  onSortChange,
  ownUserId,
  canOpenUser,
  canWriteOff,
  trail,
  onPageChange,
  onRetry,
  onWriteOff,
}: InactiveDebtorsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const debtorColumns = useDebtorColumns(canOpenUser, trail);
  const columns = COLUMN_IDS.flatMap((id) => debtorColumns.filter((column) => column.id === id));
  const action: DebtColumn<BalanceResponse> = {
    id: 'actions',
    header: <span className="sr-only">{t('debtors.table.actions')}</span>,
    skeleton: 'w-28',
    align: 'right',
    cell: (debtor) =>
      debtor.id === ownUserId ? null : (
        <Button
          aria-label={t('writeOffs.inactive.actionFor', { name: formatUserName(debtor) })}
          className="whitespace-nowrap"
          onClick={() => onWriteOff(debtor)}
          size="sm"
          type="button"
          variant="outline"
        >
          <FileX2 aria-hidden="true" className="size-3.5" />
          {t('writeOffs.inactive.action')}
        </Button>
      ),
  };

  return (
    <DebtListCard
      columns={canWriteOff ? [...columns, action] : columns}
      defaultSort="balance"
      emptyMessage={t('writeOffs.inactive.empty')}
      errorMessage={t('debtors.loadError')}
      explanation={canWriteOff ? t('writeOffs.inactive.explanation') : undefined}
      fill={false}
      onSortChange={onSortChange}
      paging={{ page, pageSize: INACTIVE_DEBTORS_PAGE_SIZE, onPageChange }}
      onRetry={onRetry}
      rowContent={canWriteOff ? 'control' : 'text'}
      rows={debtors}
      skeletonRows={3}
      sort={sort}
      state={state}
      summary={t('debtors.summary', {
        count: debtors.length,
        amount: formatMoney(
          -sumCents(debtors.map(({ amount }) => amount)),
          moneyLocale(i18n.language),
        ),
      })}
      testId="inactive-debtors"
      title={t('writeOffs.inactive.title')}
    />
  );
}
