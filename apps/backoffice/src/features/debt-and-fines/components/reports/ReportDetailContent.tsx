import type { DebtReport, DebtReportKind } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Ban, Download, Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../../layouts/BackofficeBreadcrumb';
import { REPORT_SCREEN } from '../../hooks/access.pure';
import { useScreenCrumb } from '../../hooks/useScreenCrumb';
import {
  formatDate,
  formatDateTime,
  formatPeriod,
  formatReportNumber,
  formatUserName,
  type DebtErrorKey,
} from '../../hooks/debt.pure';
import { isAlreadyCancelled } from '../../hooks/report-form.pure';
import type { DebtPdfControl } from '../../hooks/useDebtPdf';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EditReferenceDialog } from './EditReferenceDialog';
import { PdfVersionsCard, type PdfVersionsState } from './PdfVersionsCard';
import { ReportFigures } from './ReportFigures';

export interface ReportPageProps {
  kind: DebtReportKind;
  reportId: number;
  report: DebtReport | undefined;
  versions: PdfVersionsState;
  canUpdate: boolean;
  canCancel: boolean;
  pdf: DebtPdfControl;
  onRetryVersions: () => void;
  onUpdateReference: (reference: string) => Promise<DebtErrorKey | null>;
  onCancel: () => Promise<DebtErrorKey | null>;
}

export type ReportDetailContentProps =
  | ({ state: 'report' } & ReportPageProps)
  | { state: 'notFound' | 'noAccess'; kind: DebtReportKind }
  | { state: 'failed'; kind: DebtReportKind; onRetry: () => void };

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-h-5 text-sm wrap-anywhere">
        {children ?? <Skeleton className="h-5 w-32" />}
      </dd>
    </div>
  );
}

function ReportPage({
  kind,
  reportId,
  report,
  versions,
  canUpdate,
  canCancel,
  pdf,
  onRetryVersions,
  onUpdateReference,
  onCancel,
}: ReportPageProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const [dialog, setDialog] = useState<'edit' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DebtErrorKey | null>(null);
  const number = formatReportNumber(kind, reportId);
  const cancelled = Boolean(report?.cancelledAt);
  const crumb = useScreenCrumb(REPORT_SCREEN[kind], 'reports');

  function showDialog(next: 'edit' | 'cancel' | null) {
    setError(null);
    setDialog(next);
  }

  async function run(action: () => Promise<DebtErrorKey | null>) {
    setBusy(true);
    setError(null);
    const failure = await action();
    setBusy(false);
    setError(failure);
    if (failure === null || isAlreadyCancelled(failure)) setDialog(null);
  }

  return (
    <div
      aria-busy={report === undefined}
      className="grid gap-6"
      data-testid={report ? 'report-detail' : 'report-detail-loading'}
    >
      <div className="grid gap-2">
        <BackofficeBreadcrumb current={number} fallback={crumb} proofMask />
        <PageHeader
          badge={
            report?.cancelledAt ? (
              <Badge variant="neutral">
                <span data-proof-mask="fixed">
                  {t('reports.cancelledOn', {
                    date: formatDate(report.cancelledAt, i18n.language),
                  })}
                </span>
              </Badge>
            ) : undefined
          }
          title={<span data-proof-mask="fixed">{number}</span>}
        />
      </div>

      {error && dialog === null ? (
        <Alert variant="destructive">{t(`errors.${error}`)}</Alert>
      ) : null}
      {pdf.error ? <Alert variant="destructive">{t(`errors.${pdf.error}`)}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid gap-6">
          <Card data-testid="report-details">
            <CardHeader>
              <CardTitle>{t(`reports.detail.title.${kind}`)}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label={t('reports.table.period')}>
                  {report && formatPeriod(report.fromDate, report.toDate, i18n.language)}
                </Detail>
                <Detail label={t('reports.table.reference')}>{report?.reference}</Detail>
                <Detail label={t('reports.table.storedBy')}>
                  {report && formatUserName(report.createdBy)}
                </Detail>
                <Detail label={t('reports.table.storedOn')}>
                  {report && (
                    <time dateTime={report.createdAt}>
                      {formatDateTime(report.createdAt, i18n.language)}
                    </time>
                  )}
                </Detail>
              </dl>
            </CardContent>
          </Card>
          <Card data-testid="report-figures-card">
            <CardHeader>
              <CardTitle>{t('reports.detail.figures')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ReportFigures figures={report} kind={kind} />
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6">
          <Card data-testid="report-actions">
            <CardHeader>
              <CardTitle>{t('reports.detail.actions')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5">
              <Button
                disabled={!report || pdf.pending}
                onClick={() =>
                  void pdf.download({ type: 'report', kind, id: reportId }, `${number}.pdf`)
                }
                type="button"
              >
                <Download aria-hidden="true" className="size-4" />
                {pdf.pending ? t('common.downloading') : t('common.downloadPdf')}
              </Button>
              {canUpdate && !cancelled ? (
                <Button
                  disabled={!report}
                  onClick={() => showDialog('edit')}
                  type="button"
                  variant="outline"
                >
                  <Pencil aria-hidden="true" className="size-4" />
                  {t('reports.reference.edit')}
                </Button>
              ) : null}
              {canCancel && !cancelled ? (
                <Button
                  disabled={!report}
                  onClick={() => showDialog('cancel')}
                  type="button"
                  variant="outline"
                >
                  <Ban aria-hidden="true" className="size-4 text-destructive" />
                  {t('reports.cancel.action')}
                </Button>
              ) : null}
            </CardContent>
          </Card>
          <PdfVersionsCard
            downloading={pdf.pending}
            onDownload={({ id: pdfId, version }) =>
              void pdf.download(
                { type: 'report', kind, id: reportId, pdfId },
                `${number}-v${version}.pdf`,
              )
            }
            onRetry={onRetryVersions}
            versions={versions}
          />
        </div>
      </div>

      {report ? (
        <>
          <EditReferenceDialog
            busy={busy}
            error={error}
            onOpenChange={(open) => showDialog(open ? 'edit' : null)}
            onSave={(reference) => void run(() => onUpdateReference(reference))}
            open={dialog === 'edit'}
            reference={report.reference}
          />
          <ConfirmDialog
            busy={busy}
            icon={Ban}
            confirmLabel={t('reports.cancel.action')}
            consequences={[t('reports.cancel.stays'), t(`reports.cancel.released.${kind}`)]}
            summary={t('reports.cancel.summary')}
            destructive
            error={error}
            onConfirm={() => void run(onCancel)}
            onOpenChange={(open) => showDialog(open ? 'cancel' : null)}
            open={dialog === 'cancel'}
            title={t('reports.cancel.title', { number })}
          />
        </>
      ) : null}
    </div>
  );
}

export function ReportDetailContent(props: ReportDetailContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const crumb = useScreenCrumb(REPORT_SCREEN[props.kind], 'reports');
  if (props.state === 'report') return <ReportPage {...props} />;
  return (
    <div className="grid gap-4">
      <BackofficeBreadcrumb current={t(`reports.detail.title.${props.kind}`)} fallback={crumb} />
      <Card>
        {props.state === 'failed' ? (
          <CardContent className="flex flex-col items-start gap-4 p-6">
            <Alert className="w-full" variant="destructive">
              {t('reports.detail.loadError')}
            </Alert>
            <Button onClick={props.onRetry} type="button" variant="outline">
              {t('common.retry')}
            </Button>
          </CardContent>
        ) : (
          <CardContent className="p-8">
            <EmptyState
              action={
                <Button asChild variant="outline">
                  <Link search={crumb.search as never} to={crumb.to}>
                    {t('reports.detail.backToList')}
                  </Link>
                </Button>
              }
              description={t(`reports.detail.${props.state}.description`)}
              title={t(`reports.detail.${props.state}.title`)}
            />
          </CardContent>
        )}
      </Card>
    </div>
  );
}
