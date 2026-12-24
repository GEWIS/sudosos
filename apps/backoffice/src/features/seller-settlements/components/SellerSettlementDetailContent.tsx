import type {
  PdfVersionResponse,
  ReportResponse,
  SellerPayoutResponse,
  UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Money,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Download, RefreshCw, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import {
  formatDateTime,
  formatEuroCents,
  formatOrganName,
  formatSellerPayoutNumber,
  formatSettlementPeriod,
  isReversedPayout,
  settlementDriftCents,
  type SellerPayoutErrorKey,
} from '../hooks/seller-settlements.pure';
import type { SellerPayoutPdfController } from '../hooks/useSellerPayoutPdf';
import {
  ConfirmSettlementActionDialog,
  type SettlementConfirmAction,
} from './ConfirmSettlementActionDialog';
import { SalesReportBreakdown } from './SalesReportBreakdown';
import { SettlementStatusBadge } from './SettlementStatusBadge';

export type SellerSettlementDetailState = 'loading' | 'ready' | 'notFound' | 'noAccess' | 'failed';
export type OrganBalanceState = 'hidden' | 'loading' | 'loaded' | 'error';
export type SettlementReportState = 'loading' | 'loaded' | 'error' | 'unavailable';

export interface SellerSettlementDetailContentProps {
  state: SellerSettlementDetailState;
  trail: readonly BreadcrumbCrumb[];
  payout?: SellerPayoutResponse;
  reportState?: SettlementReportState;
  report?: ReportResponse;
  pdfVersions?: readonly PdfVersionResponse[];
  canUpdate?: boolean;
  canDelete?: boolean;
  canReadUser?: boolean;
  organAccount?: UserResponse;
  balanceState?: OrganBalanceState;
  organBalanceCents?: number;
  busyAction?: SettlementConfirmAction | null;
  actionError?: SellerPayoutErrorKey | null;
  pdf?: SellerPayoutPdfController;
  onRetry?: () => void;
  onAction?: (action: SettlementConfirmAction) => Promise<boolean>;
}

function DetailSkeleton({
  fallbackCrumb,
}: {
  fallbackCrumb: BreadcrumbCrumb;
}) {
  return (
    <div className="grid gap-6" data-testid="seller-settlement-detail-loading">
      <div className="grid gap-2">
        <BackofficeBreadcrumb current="..." fallback={fallbackCrumb} />
        <div className="flex items-center justify-between gap-4">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="grid gap-6">
          <Card>
            <CardContent className="grid gap-3 p-6">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-4 w-48" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="grid gap-3 p-6">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
        </div>
        <div className="grid gap-6">
          <Card>
            <CardContent className="grid gap-3 p-6">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function SellerSettlementDetailContent(props: SellerSettlementDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const [confirmAction, setConfirmAction] = useState<SettlementConfirmAction | null>(null);
  const fallbackCrumb: BreadcrumbCrumb = { label: t('title'), to: '/seller-settlements' };

  if (props.state === 'loading') {
    return <DetailSkeleton fallbackCrumb={fallbackCrumb} />;
  }

  if (props.state === 'noAccess') {
    return (
      <div className="grid gap-6">
        <BackofficeBreadcrumb current={t('states.noAccessTitle')} fallback={fallbackCrumb} />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              description={t('states.noAccessDescription')}
              title={t('states.noAccessTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (props.state === 'notFound') {
    return (
      <div className="grid gap-6">
        <BackofficeBreadcrumb current={t('states.notFoundTitle')} fallback={fallbackCrumb} />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              action={
                <Link to="/seller-settlements">
                  <Button type="button" variant="outline">
                    {t('actions.backToList')}
                  </Button>
                </Link>
              }
              description={t('states.notFoundDescription')}
              title={t('states.notFoundTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (props.state === 'failed' || !props.payout) {
    return (
      <div className="grid gap-6">
        <BackofficeBreadcrumb current={t('states.failedTitle')} fallback={fallbackCrumb} />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              action={
                props.onRetry ? (
                  <Button onClick={props.onRetry} type="button" variant="outline">
                    {t('actions.retry')}
                  </Button>
                ) : undefined
              }
              description={t('states.failedDescription')}
              title={t('states.failedTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const {
    payout,
    trail,
    reportState = 'loading',
    report,
    pdfVersions = [],
    canUpdate = false,
    canDelete = false,
    canReadUser = false,
    organAccount,
    balanceState = 'hidden',
    organBalanceCents,
    busyAction = null,
    actionError = null,
    pdf,
    onAction,
  } = props;

  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const number = formatSellerPayoutNumber(payout.id);
  const organName = formatOrganName(payout.requestedBy);
  const reversed = isReversedPayout(payout);
  const settledCents = payout.amount.amount;
  const liveCents = report?.totalInclVat.amount;
  const driftCents =
    !reversed && liveCents !== undefined ? settlementDriftCents(settledCents, liveCents) : 0;
  const hasDrift = driftCents !== 0;
  const organDeleted = organAccount?.deleted === true;
  const canDownloadCurrent = !reversed || pdfVersions.length > 0;
  const canReconcileNow = !reversed && canUpdate && hasDrift && !organDeleted;
  const canReverseNow = !reversed && canDelete && !organDeleted;

  const userTrail = extendBreadcrumbTrail(trail, {
    label: number,
    to: '/seller-settlements/$settlementId',
    params: { settlementId: String(payout.id) },
  });

  async function handleConfirm(action: SettlementConfirmAction) {
    if (onAction) {
      await onAction(action);
    }
    setConfirmAction(null);
  }

  return (
    <div className="grid gap-6" data-testid="seller-settlement-detail-ready">
      <div className="grid gap-2">
        <BackofficeBreadcrumb current={number} fallback={fallbackCrumb} />
        <PageHeader actions={<SettlementStatusBadge reversed={reversed} />} title={number} />
      </div>

      {actionError ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${actionError}`)}
        </Alert>
      ) : null}

      {pdf?.error ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${pdf.error}`)}
        </Alert>
      ) : null}

      {reversed ? (
        <Alert variant="warning">{t('detail.reversedNotice')}</Alert>
      ) : hasDrift && liveCents !== undefined ? (
        <Alert variant="warning">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold">{t('detail.driftTitle')}</div>
              <div className="text-xs">
                {t('detail.driftBody', {
                  settled: formatEuroCents(settledCents, locale),
                  live: formatEuroCents(liveCents, locale),
                  diff: `${driftCents > 0 ? '+' : ''}${formatEuroCents(driftCents, locale)}`,
                })}
              </div>
            </div>
            {canReconcileNow ? (
              <Button
                disabled={busyAction !== null}
                onClick={() => setConfirmAction('reconcile')}
                size="sm"
                type="button"
                variant="primary"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                {t('actions.reconcileToLive')}
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('detail.summaryCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 pt-0">
              <div className="grid gap-1">
                <div className="text-xs font-medium text-muted-foreground">
                  {t('detail.settledAmount')}
                </div>
                <div className="text-2xl font-bold text-foreground">
                  <Money cents={settledCents} locale={locale} />
                </div>
              </div>

              <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    {t('detail.reference')}
                  </div>
                  <div className="mt-0.5 text-sm font-medium text-foreground">
                    {payout.reference}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    {t('detail.period')}
                  </div>
                  <div className="mt-0.5 text-sm font-medium text-foreground">
                    {formatSettlementPeriod(payout.startDate, payout.endDate, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    {t('detail.createdAt')}
                  </div>
                  <div className="mt-0.5 text-sm text-foreground">
                    <time dateTime={payout.createdAt}>
                      {formatDateTime(payout.createdAt ?? '', locale)}
                    </time>
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    {reversed ? t('detail.reversedAt') : t('detail.updatedAt')}
                  </div>
                  <div className="mt-0.5 text-sm text-foreground">
                    <time dateTime={reversed && payout.reversedAt ? payout.reversedAt : payout.updatedAt}>
                      {formatDateTime(
                        (reversed && payout.reversedAt ? payout.reversedAt : payout.updatedAt) ?? '',
                        locale,
                      )}
                    </time>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card data-testid="seller-settlement-report-card">
            <CardHeader>
              <CardTitle>{t('detail.reportCard')}</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {reversed || reportState === 'unavailable' ? (
                <p className="text-sm text-muted-foreground">{t('detail.reportUnavailableReversed')}</p>
              ) : reportState === 'loading' ? (
                <div className="grid gap-3">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-32 w-full" />
                </div>
              ) : reportState === 'error' || !report ? (
                <p className="text-sm text-destructive">{t('detail.reportError')}</p>
              ) : (
                <SalesReportBreakdown locale={locale} report={report} />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('detail.organ')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 pt-0">
              <div className="flex flex-wrap items-center gap-2">
                {canReadUser ? (
                  <Link
                    className="font-medium text-foreground hover:underline"
                    params={{ userId: String(payout.requestedBy.id) }}
                    state={breadcrumbLinkState(userTrail)}
                    to="/users/$userId"
                  >
                    {organName}
                  </Link>
                ) : (
                  <span className="font-medium text-foreground">{organName}</span>
                )}
                {organDeleted ? (
                  <Badge variant="destructive">{t('detail.deletedBadge')}</Badge>
                ) : organAccount && !organAccount.active ? (
                  <Badge variant="neutral">{t('detail.inactiveBadge')}</Badge>
                ) : null}
              </div>

              {balanceState !== 'hidden' ? (
                <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('detail.organBalance')}
                  </span>
                  {balanceState === 'loading' ? (
                    <Skeleton className="h-5 w-20" />
                  ) : balanceState === 'error' ? (
                    <span className="text-xs text-destructive">{t('detail.balanceError')}</span>
                  ) : organBalanceCents !== undefined ? (
                    <span className="font-semibold">
                      <Money cents={organBalanceCents} locale={locale} />
                    </span>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card data-testid="settlement-actions-card">
            <CardHeader>
              <CardTitle>{t('detail.actionsCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5 pt-0">
              {canDownloadCurrent && pdf ? (
                <Button
                  disabled={pdf.pending}
                  onClick={() => void pdf.downloadCurrent(payout.id)}
                  type="button"
                  variant={canReconcileNow ? 'outline' : 'primary'}
                >
                  <Download aria-hidden="true" className="size-4" />
                  {pdf.pending ? t('actions.downloadingPdf') : t('actions.downloadPdf')}
                </Button>
              ) : null}

              {canReconcileNow ? (
                <Button
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction('reconcile')}
                  type="button"
                  variant="primary"
                >
                  <RefreshCw aria-hidden="true" className="size-4" />
                  {t('actions.reconcile')}
                </Button>
              ) : null}

              {canReverseNow ? (
                <Button
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction('reverse')}
                  type="button"
                  variant="outline"
                >
                  <RotateCcw aria-hidden="true" className="size-4 text-destructive" />
                  {t('actions.reverse')}
                </Button>
              ) : null}
            </CardContent>
          </Card>

          <Card data-testid="settlement-pdfs-card">
            <CardHeader>
              <CardTitle>{t('detail.pdfsCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5 pt-0">
              {reversed ? (
                <p className="text-xs text-muted-foreground">{t('detail.pdfsNoNewOnReversed')}</p>
              ) : null}
              {pdfVersions.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('detail.pdfsEmpty')}</p>
              ) : (
                <div className="divide-y divide-border">
                  {pdfVersions.map((version) => (
                    <div
                      className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                      key={version.id}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground">
                          {t('detail.pdfVersion', { id: version.id })}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <time dateTime={version.createdAt}>
                            {formatDateTime(version.createdAt, locale)}
                          </time>
                        </div>
                      </div>
                      {pdf ? (
                        <Button
                          aria-label={`${t('actions.download')} ${t('detail.pdfVersion', { id: version.id })}`}
                          disabled={pdf.pendingVersionId === version.id}
                          onClick={() => void pdf.downloadVersion(payout.id, version.id)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          <Download aria-hidden="true" className="size-3.5" />
                          {t('actions.download')}
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmSettlementActionDialog
        action={confirmAction}
        busy={busyAction !== null}
        liveFormatted={formatEuroCents(liveCents ?? settledCents, locale)}
        number={number}
        onClose={() => setConfirmAction(null)}
        onConfirm={(act) => void handleConfirm(act)}
        organName={organName}
        settledFormatted={formatEuroCents(settledCents, locale)}
      />
    </div>
  );
}
