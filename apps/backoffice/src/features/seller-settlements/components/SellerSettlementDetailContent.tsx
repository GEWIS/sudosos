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
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Download, RefreshCw, Undo2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  crumbKey,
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
  type SettlementDetailTab,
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
  tab?: SettlementDetailTab;
  onTabChange?: (tab: SettlementDetailTab) => void;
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

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium break-words text-foreground">{children}</dd>
    </div>
  );
}

function DetailSkeleton({
  fallbackCrumb,
}: {
  fallbackCrumb: BreadcrumbCrumb;
}) {
  return (
    <div
      className="flex flex-col gap-3 lg:min-h-0 lg:flex-1"
      data-testid="seller-settlement-detail-loading"
      data-viewport-fit=""
    >
      <BackofficeBreadcrumb fallback={fallbackCrumb} isLoading />
      <div className="flex shrink-0 flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-start lg:gap-x-4">
        <div className="flex items-center gap-3 sm:min-h-10 lg:flex-1 lg:basis-72">
          <div className="text-2xl leading-tight sm:text-3xl">
            <Skeleton className="h-[1lh] w-48" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
        <div className="flex flex-wrap gap-2 lg:mb-5">
          <Skeleton className="h-10 w-38.5 shrink-0 rounded-lg" />
          <Skeleton className="h-10 w-46 shrink-0 rounded-lg" />
        </div>
      </div>
      <div>
        <div className="flex h-[42px] items-center gap-7 border-b border-border px-3.5">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <Card>
            <CardContent className="grid gap-4 p-6">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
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
        <BackofficeBreadcrumb fallback={fallbackCrumb} />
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
        <BackofficeBreadcrumb fallback={fallbackCrumb} />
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
        <BackofficeBreadcrumb fallback={fallbackCrumb} />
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
    tab = 'overview',
    onTabChange,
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

  const currentCrumb: BreadcrumbCrumb = {
    label: number,
    to: '/seller-settlements/$settlementId',
    params: { settlementId: String(payout.id) },
  };
  const userTrail = extendBreadcrumbTrail(trail, currentCrumb);

  async function handleConfirm(action: SettlementConfirmAction) {
    if (onAction) {
      await onAction(action);
    }
    setConfirmAction(null);
  }

  return (
    <div
      className="flex flex-col gap-3 lg:min-h-0 lg:flex-1"
      data-testid="seller-settlement-detail-ready"
      data-viewport-fit=""
    >
      <BackofficeBreadcrumb
        current={number}
        currentKey={crumbKey(currentCrumb)}
        fallback={fallbackCrumb}
        proofMask
      />
      <header className="flex shrink-0 flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-start lg:gap-x-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10 lg:flex-1 lg:basis-72">
          <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
            <span data-proof-mask="fixed">{number}</span>
          </h1>
          <SettlementStatusBadge reversed={reversed} />
        </div>
        <div className="flex max-w-full shrink-0 flex-col gap-1 lg:ml-auto lg:items-end">
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {canDownloadCurrent && pdf ? (
              <Button
                disabled={pdf.pending}
                onClick={() => void pdf.downloadCurrent(payout.id)}
                variant="outline"
              >
                <Download aria-hidden="true" className="size-4" />
                {t('actions.downloadPdf')}
              </Button>
            ) : null}
            {canReconcileNow ? (
              <Button
                disabled={busyAction !== null}
                onClick={() => setConfirmAction('reconcile')}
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
                variant="outline"
              >
                <Undo2 aria-hidden="true" className="size-4 text-destructive" />
                {t('actions.reverse')}
              </Button>
            ) : null}
          </div>
          <p className="min-h-4 text-xs text-muted-foreground" role="status">
            {pdf?.pending ? t('actions.downloadingPdf') : ''}
          </p>
        </div>
      </header>

      {actionError ? (
        <Alert className="shrink-0" role="alert" variant="destructive">
          {t(`errors.${actionError}`)}
        </Alert>
      ) : null}

      {pdf?.error ? (
        <Alert className="shrink-0" role="alert" variant="destructive">
          {t(`errors.${pdf.error}`)}
        </Alert>
      ) : null}

      {reversed ? (
        <Alert className="shrink-0" variant="warning">
          {t('detail.reversedNotice')}
        </Alert>
      ) : hasDrift && liveCents !== undefined ? (
        <Alert className="shrink-0" variant="warning">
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

      <Tabs
        className="lg:min-h-0 lg:flex-1"
        data-testid="seller-settlement-detail-tabs"
        onValueChange={(value) => onTabChange?.(value === 'sales' ? 'sales' : 'overview')}
        value={tab}
        variant="underline"
      >
        <TabsList className="shrink-0">
          <TabsTrigger value="overview">{t('detail.tabs.overview')}</TabsTrigger>
          <TabsTrigger value="sales">{t('detail.tabs.sales')}</TabsTrigger>
        </TabsList>

        <TabsContent className="rounded-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto" value="overview">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            <Card data-testid="seller-settlement-summary">
              <CardHeader className="pb-3">
                <CardTitle>{t('detail.summaryCard')}</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-4 sm:grid-cols-2">
                  <SummaryItem label={t('detail.settledAmount')}>
                    <span className="text-2xl font-bold">
                      <Money cents={settledCents} locale={locale} />
                    </span>
                  </SummaryItem>
                  <SummaryItem label={t('detail.organ')}>
                    <span className="flex flex-wrap items-center gap-2">
                      {canReadUser ? (
                        <Link
                          className="hover:underline"
                          params={{ userId: String(payout.requestedBy.id) }}
                          state={breadcrumbLinkState(userTrail)}
                          to="/users/$userId"
                        >
                          {organName}
                        </Link>
                      ) : (
                        organName
                      )}
                      {organDeleted ? (
                        <Badge variant="destructive">{t('detail.deletedBadge')}</Badge>
                      ) : organAccount && !organAccount.active ? (
                        <Badge variant="neutral">{t('detail.inactiveBadge')}</Badge>
                      ) : null}
                    </span>
                  </SummaryItem>
                  <SummaryItem label={t('detail.reference')}>{payout.reference}</SummaryItem>
                  <SummaryItem label={t('detail.period')}>
                    {formatSettlementPeriod(payout.startDate, payout.endDate, locale)}
                  </SummaryItem>
                  <SummaryItem label={t('detail.createdAt')}>
                    <time dateTime={payout.createdAt}>
                      {formatDateTime(payout.createdAt ?? '', locale)}
                    </time>
                  </SummaryItem>
                  <SummaryItem label={reversed ? t('detail.reversedAt') : t('detail.updatedAt')}>
                    <time
                      dateTime={reversed && payout.reversedAt ? payout.reversedAt : payout.updatedAt}
                    >
                      {formatDateTime(
                        (reversed && payout.reversedAt ? payout.reversedAt : payout.updatedAt) ?? '',
                        locale,
                      )}
                    </time>
                  </SummaryItem>
                  {balanceState !== 'hidden' ? (
                    <SummaryItem label={t('detail.organBalance')}>
                      {balanceState === 'loading' ? (
                        <Skeleton className="h-5 w-20" />
                      ) : balanceState === 'error' ? (
                        <span className="text-destructive">{t('detail.balanceError')}</span>
                      ) : organBalanceCents !== undefined ? (
                        <Money cents={organBalanceCents} locale={locale} />
                      ) : null}
                    </SummaryItem>
                  ) : null}
                </dl>
              </CardContent>
            </Card>

            <Card data-testid="settlement-pdfs-card">
              <CardHeader className="pb-3">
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
                            <span data-proof-mask="compact">
                              {t('detail.pdfVersion', { id: version.id })}
                            </span>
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
        </TabsContent>

        <TabsContent className="flex flex-col lg:min-h-0 lg:flex-1" value="sales">
          <Card
            className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
            data-testid="seller-settlement-report-card"
          >
            <CardContent className="flex flex-col py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              {reversed || reportState === 'unavailable' ? (
                <p className="text-sm text-muted-foreground">
                  {t('detail.reportUnavailableReversed')}
                </p>
              ) : reportState === 'loading' ? (
                <div className="grid gap-3">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-32 w-full" />
                </div>
              ) : reportState === 'error' || !report ? (
                <p className="text-sm text-destructive">{t('detail.reportError')}</p>
              ) : (
                <div className="flex flex-col lg:min-h-64 lg:flex-1">
                  <SalesReportBreakdown locale={locale} report={report} />
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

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
