import { useDebtReports, type DebtReportKind } from '@sudosos/api';
import { useNavigate } from '@tanstack/react-router';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { lastReportEnd, REPORT_ROUTE } from '../../hooks/report-form.pure';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { ReportButton } from './ReportButton';
import { ReportsCard } from './ReportsCard';

export interface ReportsTabProps extends DebtTabProps {
  kind: DebtReportKind;
}

export function ReportsTab({ kind, ...tab }: ReportsTabProps) {
  const navigate = useNavigate();
  const list = useDebtReports(kind);
  return (
    <ReportsCard
      {...tab}
      actions={
        <ReportButton
          kind={kind}
          lastEnd={list.data ? lastReportEnd(list.data) : undefined}
          trail={tab.trail}
        />
      }
      kind={kind}
      onOpenReport={(reportId) =>
        void navigate({
          to: REPORT_ROUTE[kind],
          params: { reportId: String(reportId) },
          state: breadcrumbLinkState(tab.trail),
        })
      }
      onRetry={() => void list.refetch()}
      reports={list.data ?? []}
      state={listState(list)}
    />
  );
}
