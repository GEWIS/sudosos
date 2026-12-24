import type { WriteOffResponse } from '@sudosos/api';
import { Button, formatMoney } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { Download, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { formatDate, formatUserName, moneyLocale, sumCents } from '../../hooks/debt.pure';
import { Amount } from '../shared/Amount';
import { DayInput } from '../shared/DayInput';
import { DebtListCard, type DebtColumn, type DebtListState } from '../shared/DebtListCard';
import { NameSearch } from '../shared/NameSearch';
import type { DebtTabProps } from '../shared/tab-props';
import { formatWriteOffNumber } from './write-off.pure';

const WRITE_OFFS_PAGE_SIZE = 20;

export interface WriteOffsCardProps extends DebtTabProps {
  state: DebtListState;
  writeOffs: readonly WriteOffResponse[];
  onRetry: () => void;
  onOpen: (id: number) => void;
  pendingPdfId: number | null;
  onDownloadPdf: (id: number) => void;
}

export function WriteOffsCard({
  state,
  writeOffs,
  search,
  trail,
  onSearchChange,
  onRetry,
  onOpen,
  pendingPdfId,
  onDownloadPdf,
}: WriteOffsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const id = useId();
  const filtered = search.name !== '' || search.from !== '' || search.till !== '';

  const columns: DebtColumn<WriteOffResponse>[] = [
    {
      id: 'number',
      sortValue: (writeOff) => writeOff.id,
      firstSort: 'desc',
      header: t('writeOffs.table.number'),
      skeleton: 'w-24',
      cell: (writeOff) => (
        <Link
          className="whitespace-nowrap font-medium tabular-nums underline-offset-4 group-hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          params={{ writeOffId: String(writeOff.id) }}
          state={breadcrumbLinkState(trail)}
          to="/debt-and-fines/write-offs/$writeOffId"
        >
          {formatWriteOffNumber(writeOff.id)}
        </Link>
      ),
    },
    {
      id: 'person',
      sortValue: ({ to }) => formatUserName(to),
      header: t('writeOffs.table.person'),
      skeleton: 'w-36',
      cell: ({ to }) => (
        <span className="block max-w-64 truncate" title={formatUserName(to)}>
          {formatUserName(to)}
        </span>
      ),
    },
    {
      id: 'date',
      sortValue: ({ createdAt }) => createdAt,
      firstSort: 'desc',
      header: t('writeOffs.table.date'),
      skeleton: 'w-24',
      cell: ({ createdAt }) => (
        <time className="whitespace-nowrap tabular-nums text-muted-foreground" dateTime={createdAt}>
          {formatDate(createdAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'amount',
      sortValue: ({ amount }) => amount.amount,
      firstSort: 'desc',
      header: t('writeOffs.table.amount'),
      skeleton: 'w-16',
      align: 'right',
      cell: ({ amount }) => <Amount cents={amount.amount} strong />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">{t('debtors.table.actions')}</span>,
      skeleton: 'w-28',
      align: 'right',
      cell: (writeOff) => (
        <Button
          aria-label={t('writeOffs.downloadPdfOf', { name: formatUserName(writeOff.to) })}
          className="whitespace-nowrap"
          disabled={pendingPdfId !== null}
          onClick={() => onDownloadPdf(writeOff.id)}
          size="sm"
          type="button"
          variant="outline"
        >
          <Download aria-hidden="true" className="size-3.5" />
          {t(pendingPdfId === writeOff.id ? 'common.downloading' : 'common.downloadPdf')}
        </Button>
      ),
    },
  ];

  return (
    <DebtListCard
      columns={columns}
      description={
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-foreground"
          data-testid="write-offs-filters"
        >
          <NameSearch onChange={(name) => onSearchChange({ name })} value={search.name} />
          <DayInput
            id={`${id}-from`}
            label={t('writeOffs.filters.from')}
            onCommit={(from) => onSearchChange({ from })}
            value={search.from}
          />
          <DayInput
            id={`${id}-till`}
            label={t('writeOffs.filters.till')}
            onCommit={(till) => onSearchChange({ till })}
            value={search.till}
          />
          <Button
            className="whitespace-nowrap"
            disabled={!filtered}
            onClick={() => onSearchChange({ name: '', from: '', till: '' })}
            size="sm"
            type="button"
            variant="outline"
          >
            <X aria-hidden="true" className="size-3.5" />
            {t('common.clearFilters')}
          </Button>
        </div>
      }
      defaultSort="-date"
      emptyMessage={t(filtered ? 'writeOffs.noMatches' : 'writeOffs.empty')}
      errorMessage={t('writeOffs.loadError')}
      fill={false}
      onRetry={onRetry}
      onRowClick={({ id: writeOffId }) => onOpen(writeOffId)}
      rowContent="control"
      paging={{
        page: search.page,
        pageSize: WRITE_OFFS_PAGE_SIZE,
        onPageChange: (page) => onSearchChange({ page }),
      }}
      onSortChange={(sort) => onSearchChange({ sort })}
      rows={writeOffs}
      sort={search.sort}
      skeletonRows={3}
      state={state}
      summary={t('writeOffs.summary', {
        count: writeOffs.length,
        amount: formatMoney(
          sumCents(writeOffs.map(({ amount }) => amount)),
          moneyLocale(i18n.language),
        ),
      })}
      testId="write-offs-list"
      title={t('writeOffs.title')}
    />
  );
}
