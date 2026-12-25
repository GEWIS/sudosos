import type { DebtReport, DebtReportKind } from '@sudosos/api';
import { Badge } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import {
  formatDate,
  formatPeriod,
  formatReportNumber,
  formatUserName,
} from '../../hooks/debt.pure';
import { REPORT_ROUTE } from '../../hooks/report-form.pure';
import { Amount } from '../shared/Amount';
import { DebtListCard, type DebtColumn, type DebtListState } from '../shared/DebtListCard';
import type { DebtTabProps } from '../shared/tab-props';

export interface ReportsCardProps extends DebtTabProps {
  state: DebtListState;
  kind: DebtReportKind;
  reports: readonly DebtReport[];
  actions?: ReactNode;
  onRetry: () => void;
  onOpenReport: (reportId: number) => void;
}

export function ReportsCard({
  state,
  kind,
  reports,
  search,
  trail,
  actions,
  onSearchChange,
  onRetry,
  onOpenReport,
}: ReportsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.reports' });

  const columns: DebtColumn<DebtReport>[] = [
    {
      id: 'number',
      sortValue: ({ id }) => id,
      firstSort: 'desc',
      header: t('table.number'),
      skeleton: 'w-24',
      cell: (report) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <Link
            className="font-medium tabular-nums text-foreground underline-offset-4 group-hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            params={{ reportId: String(report.id) }}
            state={breadcrumbLinkState(trail)}
            to={REPORT_ROUTE[kind]}
          >
            <span data-proof-mask="compact">{formatReportNumber(kind, report.id)}</span>
          </Link>
          {report.cancelledAt ? (
            <Badge className="leading-4" variant="neutral">
              {t('cancelled')}
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: 'period',
      sortValue: ({ fromDate }) => fromDate,
      firstSort: 'desc',
      header: t('table.period'),
      skeleton: 'w-44',
      cell: (report) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatPeriod(report.fromDate, report.toDate, i18n.language)}
        </span>
      ),
    },
    {
      id: 'reference',
      sortValue: ({ reference }) => reference,
      header: t('table.reference'),
      skeleton: 'w-32',
      cell: (report) => (
        <span className="block max-w-56 truncate" title={report.reference}>
          {report.reference}
        </span>
      ),
    },
    {
      id: 'storedBy',
      sortValue: ({ createdBy }) => formatUserName(createdBy),
      header: t('table.storedBy'),
      skeleton: 'w-28',
      cell: (report) => {
        const name = formatUserName(report.createdBy);
        return (
          <span className="block max-w-44 truncate" title={name}>
            {name}
          </span>
        );
      },
    },
    {
      id: 'storedOn',
      sortValue: ({ createdAt }) => createdAt,
      firstSort: 'desc',
      header: t('table.storedOn'),
      skeleton: 'w-24',
      cell: (report) => (
        <time
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          dateTime={report.createdAt}
        >
          {formatDate(report.createdAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'total',
      sortValue: ({ totalInclVat }) => totalInclVat.amount,
      firstSort: 'desc',
      header: t('table.total'),
      skeleton: 'w-16',
      align: 'right',
      cell: (report) => <Amount cents={report.totalInclVat.amount} strong />,
    },
  ];

  return (
    <DebtListCard
      actions={actions}
      columns={columns}
      defaultSort="-number"
      emptyMessage={t(`table.empty.${kind}`)}
      errorMessage={t('table.loadError')}
      onRetry={onRetry}
      onRowClick={(report) => onOpenReport(report.id)}
      rows={reports}
      state={state}
      summary={t('summary', { count: reports.length })}
      tab={{ search, onSearchChange }}
      testId="debt-reports"
      title={t(`listTitle.${kind}`)}
    />
  );
}
