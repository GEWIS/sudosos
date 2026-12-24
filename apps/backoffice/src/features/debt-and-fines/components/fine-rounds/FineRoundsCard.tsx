import type { BaseFineHandoutEventResponse } from '@sudosos/api';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { formatDateTime, formatUserName } from '../../hooks/debt.pure';
import { Amount } from '../shared/Amount';
import { DebtListCard, type DebtListState } from '../shared/DebtListCard';
import { ReportedMark } from '../shared/ReportedMark';
import type { DebtTabProps } from '../shared/tab-props';

export interface FineRoundsCardProps extends DebtTabProps {
  state: DebtListState;
  rounds: readonly BaseFineHandoutEventResponse[];
  onRetry: () => void;
  onOpenRound: (handoutId: number) => void;
}

export function FineRoundsCard({
  state,
  rounds,
  trail,
  search,
  onSearchChange,
  onRetry,
  onOpenRound,
}: FineRoundsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });

  return (
    <DebtListCard
      columns={[
        {
          id: 'createdAt',
          header: t('fields.createdAt'),
          sortValue: ({ createdAt }) => createdAt,
          firstSort: 'desc',
          skeleton: 'w-36',
          cell: (round) => (
            <span className="flex items-center gap-2">
              <Link
                className="whitespace-nowrap font-medium tabular-nums underline-offset-4 hover:text-accent-text hover:underline"
                params={{ handoutId: String(round.id) }}
                state={breadcrumbLinkState(trail)}
                to="/debt-and-fines/fine-rounds/$handoutId"
              >
                <time dateTime={round.createdAt}>
                  {formatDateTime(round.createdAt, i18n.language)}
                </time>
              </Link>
              {round.reported ? <ReportedMark /> : null}
            </span>
          ),
        },
        {
          id: 'referenceDate',
          header: t('fields.referenceDate'),
          sortValue: ({ referenceDate }) => referenceDate,
          firstSort: 'desc',
          skeleton: 'w-36',
          cell: (round) => (
            <time
              className="whitespace-nowrap tabular-nums text-muted-foreground"
              dateTime={round.referenceDate}
            >
              {formatDateTime(round.referenceDate, i18n.language)}
            </time>
          ),
        },
        {
          id: 'createdBy',
          header: t('fields.createdBy'),
          skeleton: 'w-32',
          sortValue: ({ createdBy }) => createdBy && formatUserName(createdBy),
          cell: (round) => formatUserName(round.createdBy),
        },
        {
          id: 'count',
          header: t('fields.count'),
          skeleton: 'w-8',
          sortValue: ({ count }) => count,
          firstSort: 'desc',
          align: 'right',
          cell: (round) => round.count,
        },
        {
          id: 'total',
          header: t('fields.total'),
          skeleton: 'w-16',
          sortValue: ({ totalAmount }) => totalAmount.amount,
          firstSort: 'desc',
          align: 'right',
          cell: (round) => <Amount cents={round.totalAmount.amount} strong />,
        },
      ]}
      defaultSort="-createdAt"
      emptyMessage={t('list.empty')}
      errorMessage={t('list.failed')}
      onRetry={onRetry}
      onRowClick={(round) => onOpenRound(round.id)}
      rows={rounds}
      state={state}
      tab={{ search, onSearchChange }}
      testId="fine-rounds"
      title={t('title')}
    />
  );
}
