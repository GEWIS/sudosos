import type { BaseFineHandoutEventResponse } from '@sudosos/api';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { formatDateTime, formatUserName } from '../../hooks/debt.pure';
import { Amount } from '../shared/Amount';
import { DebtListCard, type DebtListState } from '../shared/DebtListCard';
import { ReportedMark } from '../shared/ReportedMark';

const FINE_ROUNDS_PAGE_SIZE = 5;

export interface FineRoundsCardProps {
  state: DebtListState;
  rounds: readonly BaseFineHandoutEventResponse[];
  trail: readonly BreadcrumbCrumb[];
  page: number;
  sort: string | undefined;
  onSortChange: (sort: string) => void;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onOpenRound: (handoutId: number) => void;
}

export function FineRoundsCard({
  state,
  rounds,
  trail,
  page,
  sort,
  onSortChange,
  onPageChange,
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
                {formatDateTime(round.createdAt, i18n.language)}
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
            <span className="whitespace-nowrap tabular-nums text-muted-foreground">
              {formatDateTime(round.referenceDate, i18n.language)}
            </span>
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
      fill={false}
      onSortChange={onSortChange}
      paging={{ page, pageSize: FINE_ROUNDS_PAGE_SIZE, onPageChange }}
      rows={rounds}
      skeletonRows={FINE_ROUNDS_PAGE_SIZE}
      sort={sort}
      state={state}
      testId="fine-rounds"
      title={t('title')}
    />
  );
}
