import {
  ApiError,
  useCancelDebtReport,
  useDebtReport,
  useDebtReportPdfVersions,
  useSession,
  useUpdateDebtReportReference,
  type DebtReportKind,
} from '@sudosos/api';
import { useParams } from '@tanstack/react-router';
import type { PdfVersionsState } from '../components/reports/PdfVersionsCard';
import { ReportDetailContent } from '../components/reports/ReportDetailContent';
import { REPORT_ENTITY } from '../hooks/access.pure';
import { debtErrorKey, parseId, type DebtErrorKey } from '../hooks/debt.pure';
import { useDebtPdf } from '../hooks/useDebtPdf';

async function failureOf(action: Promise<unknown>): Promise<DebtErrorKey | null> {
  try {
    await action;
    return null;
  } catch (error) {
    return debtErrorKey(error);
  }
}

export function ReportDetailView({ kind }: { kind: DebtReportKind }) {
  const { can } = useSession();
  const { reportId: rawId } = useParams({ strict: false }) as { reportId?: string };
  const reportId = parseId(rawId);
  const entity = REPORT_ENTITY[kind];
  const canRead = can('get', 'all', entity, '*');
  const enabled = canRead && reportId !== null;

  const detail = useDebtReport(kind, reportId ?? 0, enabled);
  const pdfVersions = useDebtReportPdfVersions(kind, reportId ?? 0, enabled);
  const update = useUpdateDebtReportReference(kind);
  const cancel = useCancelDebtReport(kind);
  const pdf = useDebtPdf();

  const status = detail.error instanceof ApiError ? detail.error.status : null;
  if (!canRead || status === 403) return <ReportDetailContent kind={kind} state="noAccess" />;
  if (reportId === null || status === 404) {
    return <ReportDetailContent kind={kind} state="notFound" />;
  }
  if (!detail.data && detail.isError) {
    return (
      <ReportDetailContent kind={kind} onRetry={() => void detail.refetch()} state="failed" />
    );
  }

  let versions: PdfVersionsState = { status: 'loading' };
  if (pdfVersions.data) versions = { status: 'loaded', versions: pdfVersions.data };
  else if (pdfVersions.isError) versions = { status: 'error' };

  return (
    <ReportDetailContent
      canCancel={can('delete', 'all', entity, '*')}
      canUpdate={can('update', 'all', entity, '*')}
      kind={kind}
      onCancel={() => failureOf(cancel.mutateAsync({ id: reportId }))}
      onRetryVersions={() => void pdfVersions.refetch()}
      onUpdateReference={(reference) =>
        failureOf(update.mutateAsync({ id: reportId, reference }))
      }
      pdf={pdf}
      report={detail.data}
      reportId={reportId}
      state="report"
      versions={versions}
    />
  );
}
