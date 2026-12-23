import { useDebtReports, type DebtReportKind } from '@sudosos/api';
import { useNavigate } from '@tanstack/react-router';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { lastReportEnd, REPORT_ROUTE } from '../../hooks/report-form.pure';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { ReportButton } from './ReportButton';
import { ReportsCard } from './ReportsCard';

export interface ReportsSectionProps extends DebtTabProps {
  kind: DebtReportKind;
}

export function ReportsSection({ kind, search, trail, onSearchChange }: ReportsSectionProps) {
  const navigate = useNavigate();
  const list = useDebtReports(kind);
  return (
    <ReportsCard
      actions={
        <ReportButton
          kind={kind}
          lastEnd={list.data ? lastReportEnd(list.data) : undefined}
          trail={trail}
        />
      }
      kind={kind}
      onOpenReport={(reportId) =>
        void navigate({
          to: REPORT_ROUTE[kind],
          params: { reportId: String(reportId) },
          state: breadcrumbLinkState(trail),
        })
      }
      onPageChange={(reportsPage) => onSearchChange({ reportsPage, page: search.page })}
      onRetry={() => void list.refetch()}
      onSortChange={(reportsSort) =>
        onSearchChange({ reportsSort, reportsPage: 1, page: search.page })
      }
      page={search.reportsPage}
      reports={list.data ?? []}
      sort={search.reportsSort}
      state={listState(list)}
      trail={trail}
    />
  );
}
