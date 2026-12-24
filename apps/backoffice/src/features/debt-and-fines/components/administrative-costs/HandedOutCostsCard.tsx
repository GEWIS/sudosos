import type { InactiveAdministrativeCostResponse } from '@sudosos/api';
import { Button, formatMoney } from '@sudosos/ui';
import { useId } from 'react';
import { Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatUserName, moneyLocale, sumCents } from '../../hooks/debt.pure';
import { Amount } from '../shared/Amount';
import { DebtListCard, type DebtColumn, type DebtListState } from '../shared/DebtListCard';
import { NameSearch } from '../shared/NameSearch';
import { ReportedMark, ReportedReason } from '../shared/ReportedMark';
import type { DebtTabProps } from '../shared/tab-props';
import { PersonName } from './PersonName';

const HANDED_OUT_PAGE_SIZE = 20;

export interface HandedOutCostsCardProps extends DebtTabProps {
  state: DebtListState;
  fees: readonly InactiveAdministrativeCostResponse[];
  canDelete: boolean;
  linkUsers: boolean;
  onDelete: (fee: InactiveAdministrativeCostResponse) => void;
  onRetry: () => void;
}

export function HandedOutCostsCard({
  state,
  fees,
  search,
  canDelete,
  linkUsers,
  trail,
  onSearchChange,
  onDelete,
  onRetry,
}: HandedOutCostsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const filtered = search.name !== '';
  const reasonId = useId();
  const locale = moneyLocale(i18n.language);

  const columns: DebtColumn<InactiveAdministrativeCostResponse>[] = [
    {
      id: 'person',
      header: t('administrativeCosts.columns.person'),
      skeleton: 'w-40',
      sortValue: ({ from }) => formatUserName(from),
      cell: (fee) => (
        <span className="flex items-center gap-2">
          <PersonName linked={linkUsers} trail={trail} user={fee.from} />
          {fee.reported ? <ReportedMark /> : null}
        </span>
      ),
    },
    {
      id: 'handedOutOn',
      sortValue: ({ createdAt }) => createdAt,
      firstSort: 'desc',
      header: t('administrativeCosts.columns.handedOutOn'),
      skeleton: 'w-24',
      cell: (fee) => (
        <time
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          dateTime={fee.createdAt}
        >
          {formatDate(fee.createdAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'amount',
      sortValue: ({ amount }) => amount.amount,
      firstSort: 'desc',
      header: t('administrativeCosts.columns.amount'),
      skeleton: 'w-16',
      align: 'right',
      cell: (fee) => <Amount cents={fee.amount.amount} strong />,
    },
  ];
  if (canDelete) {
    columns.push({
      id: 'delete',
      header: <span className="sr-only">{t('administrativeCosts.delete.action')}</span>,
      skeleton: 'w-16',
      align: 'right',
      cell: (fee) => (
        <Button
          aria-describedby={fee.reported ? reasonId : undefined}
          aria-label={t('administrativeCosts.delete.label', {
            name: formatUserName(fee.from),
            amount: formatMoney(fee.amount.amount, locale),
          })}
          disabled={fee.reported}
          onClick={() => onDelete(fee)}
          size="sm"
          type="button"
          variant="outline"
        >
          <Trash2 aria-hidden="true" className="size-3.5" />
          {t('administrativeCosts.delete.action')}
        </Button>
      ),
    });
  }

  return (
    <DebtListCard
      actions={
        <>
          <NameSearch onChange={(name) => onSearchChange({ name })} value={search.name} />
          <Button
            disabled={!filtered}
            onClick={() => onSearchChange({ name: '' })}
            size="sm"
            type="button"
            variant="outline"
          >
            <X aria-hidden="true" className="size-3.5" />
            {t('common.clearFilters')}
          </Button>
        </>
      }
      columns={columns}
      defaultSort="-handedOutOn"
      emptyMessage={t(
        filtered
          ? 'administrativeCosts.handedOut.noMatches'
          : 'administrativeCosts.handedOut.empty',
      )}
      errorMessage={t('administrativeCosts.handedOut.loadError')}
      fill={false}
      footer={
        canDelete && state === 'loaded' && fees.some(({ reported }) => reported) ? (
          <ReportedReason id={reasonId} />
        ) : undefined
      }
      onRetry={onRetry}
      paging={{
        page: search.page,
        pageSize: HANDED_OUT_PAGE_SIZE,
        onPageChange: (page) => onSearchChange({ page }),
      }}
      onSortChange={(sort) => onSearchChange({ sort })}
      sort={search.sort}
      rowContent="control"
      rows={fees}
      state={state}
      summary={t('administrativeCosts.handedOut.summary', {
        count: fees.length,
        amount: formatMoney(sumCents(fees.map(({ amount }) => amount)), locale),
      })}
      testId="administrative-costs-handed-out"
      title={t('administrativeCosts.handedOut.title')}
    />
  );
}
