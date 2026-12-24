import type { PayoutRequestResponse, UserResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableField,
  EmptyState,
  Money,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { CheckCircle2, Download, XCircle } from 'lucide-react';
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
  formatPayoutReference,
  formatUserName,
  getPayoutActionEligibility,
  sortStatusHistory,
  type PayoutErrorKey,
} from '../hooks/member-payouts.pure';
import type { PayoutPdfControl } from '../hooks/usePayoutPdf';
import {
  ConfirmPayoutActionDialog,
  type PayoutConfirmAction,
} from './ConfirmPayoutActionDialog';
import { PayoutStatusBadge } from './PayoutStatusBadge';

export interface MemberPayoutDetailReadyProps {
  state: 'ready';
  payout: PayoutRequestResponse;
  trail: readonly BreadcrumbCrumb[];
  canUpdateAll: boolean;
  canUpdateOwn: boolean;
  isOwnRequest: boolean;
  canReadUser: boolean;
  canReadBalance: boolean;
  requesterAccount?: UserResponse;
  liveBalanceState: 'hidden' | 'loading' | 'error' | 'loaded';
  liveBalanceCents?: number;
  busyAction: PayoutConfirmAction | null;
  actionError: PayoutErrorKey | null;
  pdf: PayoutPdfControl;
  onAction: (action: PayoutConfirmAction) => Promise<boolean>;
}

export type MemberPayoutDetailContentProps =
  | MemberPayoutDetailReadyProps
  | { state: 'loading'; trail: readonly BreadcrumbCrumb[] }
  | { state: 'notFound'; trail: readonly BreadcrumbCrumb[] }
  | { state: 'noAccess'; trail: readonly BreadcrumbCrumb[] }
  | { state: 'failed'; trail: readonly BreadcrumbCrumb[]; onRetry: () => void };

function DetailLoadingFrame({ fallback }: { fallback: BreadcrumbCrumb }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  return (
    <div aria-busy="true" className="grid gap-6" data-testid="member-payout-detail-loading">
      <div className="grid gap-2">
        <BackofficeBreadcrumb fallback={fallback} isLoading />
        <PageHeader
          actions={<Skeleton className="h-6 w-20 rounded-full" />}
          title={t('title')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid gap-6">
          <Card data-testid="payout-transfer-card">
            <CardHeader>
              <CardTitle>{t('detail.transferCard')}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-border pt-0">
              <div className="flex items-center justify-between py-2.5">
                <div className="grid gap-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('detail.amount')}
                  </span>
                  <Skeleton className="h-7 w-28" />
                </div>
              </div>
              {[t('detail.reference'), t('detail.accountName'), t('detail.iban')].map((label) => (
                <div className="flex items-center justify-between gap-2 py-2.5" key={label}>
                  <div className="grid gap-1">
                    <span className="text-xs font-medium text-muted-foreground">{label}</span>
                    <Skeleton className="h-5 w-44" />
                  </div>
                  <Skeleton className="h-8 w-20" />
                </div>
              ))}
              <div className="grid gap-3 pt-3 sm:grid-cols-2">
                <div className="grid gap-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('detail.createdAt')}
                  </span>
                  <Skeleton className="h-5 w-36" />
                </div>
                <div className="grid gap-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('detail.updatedAt')}
                  </span>
                  <Skeleton className="h-5 w-36" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card data-testid="payout-history-card">
            <CardHeader>
              <CardTitle>{t('detail.historyCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 pt-0">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-32" />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6">
          <Card data-testid="payout-requester-card">
            <CardHeader>
              <CardTitle>{t('detail.requesterCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 pt-0">
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('detail.requesterName')}
                </span>
                <Skeleton className="h-5 w-40" />
              </div>
              <div className="grid gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('detail.liveBalance')}
                </span>
                <Skeleton className="h-6 w-24" />
              </div>
            </CardContent>
          </Card>

          <Card data-testid="payout-actions-card">
            <CardHeader>
              <CardTitle>{t('detail.actionsCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5 pt-0">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function MemberPayoutDetailContent(props: MemberPayoutDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const [copiedField, setCopiedField] = useState<'reference' | 'accountName' | 'iban' | null>(null);
  const [confirmAction, setConfirmAction] = useState<PayoutConfirmAction | null>(null);

  const fallbackCrumb: BreadcrumbCrumb = { label: t('title'), to: '/member-payouts' };

  if (props.state === 'loading') {
    return <DetailLoadingFrame fallback={fallbackCrumb} />;
  }

  if (props.state === 'noAccess') {
    return (
      <div className="grid gap-4">
        <BackofficeBreadcrumb current={t('title')} fallback={fallbackCrumb} />
        <Card>
          <CardContent className="p-8">
            <EmptyState
              action={
                <Button asChild variant="outline">
                  <Link to="/member-payouts">{t('actions.backToList')}</Link>
                </Button>
              }
              description={t('detail.noAccessDescription')}
              title={t('detail.noAccessTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (props.state === 'notFound') {
    return (
      <div className="grid gap-4">
        <BackofficeBreadcrumb current={t('detail.notFoundTitle')} fallback={fallbackCrumb} />
        <Card>
          <CardContent className="p-8">
            <EmptyState
              action={
                <Button asChild variant="outline">
                  <Link to="/member-payouts">{t('actions.backToList')}</Link>
                </Button>
              }
              description={t('detail.notFoundDescription')}
              title={t('detail.notFoundTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (props.state === 'failed') {
    return (
      <div className="grid gap-4">
        <BackofficeBreadcrumb current={t('title')} fallback={fallbackCrumb} />
        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-6">
            <Alert className="w-full" role="alert" variant="destructive">
              {t('detail.loadError')}
            </Alert>
            <Button onClick={props.onRetry} type="button" variant="outline">
              {t('actions.retry')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const {
    payout,
    trail,
    canUpdateAll,
    canUpdateOwn,
    isOwnRequest,
    canReadUser,
    canReadBalance,
    requesterAccount,
    liveBalanceState,
    liveBalanceCents,
    busyAction,
    actionError,
    pdf,
    onAction,
  } = props;

  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const reference = formatPayoutReference(payout.id);
  const requesterName = formatUserName(payout.requestedBy);
  const amountCents = payout.amount.amount;
  const history = sortStatusHistory(payout.statuses);
  const eligibility = getPayoutActionEligibility({
    status: payout.status,
    canUpdateAll,
    canUpdateOwn,
    isOwnRequest,
    requesterDeleted: requesterAccount?.deleted,
    liveBalanceCents: liveBalanceState === 'loaded' ? liveBalanceCents : undefined,
    amountCents,
  });

  const userTrail = extendBreadcrumbTrail(trail, {
    label: reference,
    to: '/member-payouts/$payoutId',
    params: { payoutId: String(payout.id) },
  });

  const hasAnyAction =
    eligibility.canApprove ||
    eligibility.canDeny ||
    eligibility.canCancel ||
    eligibility.canDownloadPdf;

  function copyLabels(label: string) {
    return {
      copy: t('actions.copy'),
      copied: t('actions.copied'),
      copyField: t('actions.copyField', { label }),
    };
  }

  async function handleConfirm(action: PayoutConfirmAction) {
    await onAction(action);
    setConfirmAction(null);
  }

  return (
    <div className="grid gap-6" data-testid="member-payout-detail-ready">
      <div className="grid gap-2">
        <BackofficeBreadcrumb current={reference} fallback={fallbackCrumb} />
        <PageHeader
          actions={<PayoutStatusBadge state={payout.status} />}
          title={reference}
        />
      </div>

      {actionError ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${actionError}`)}
        </Alert>
      ) : null}

      {pdf.error ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${pdf.error}`)}
        </Alert>
      ) : null}

      {payout.status === 'CREATED' && eligibility.requesterDeleted ? (
        <Alert role="alert" variant="destructive">
          {t('detail.deletedWarning')}
        </Alert>
      ) : null}

      {payout.status === 'CREATED' && !eligibility.requesterDeleted && eligibility.insufficientBalance ? (
        <Alert role="alert" variant="warning">
          {t('detail.insufficientBalanceWarning')}
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid gap-6">
          <Card data-testid="payout-transfer-card">
            <CardHeader>
              <CardTitle>{t('detail.transferCard')}</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="divide-y divide-border">
                <div className="py-2.5">
                  <div className="text-xs font-medium text-muted-foreground">{t('detail.amount')}</div>
                  <div className="mt-0.5 text-xl font-bold tabular-nums">
                    <Money cents={amountCents} locale={locale} />
                  </div>
                </div>

                <CopyableField
                  copied={copiedField === 'reference'}
                  label={t('detail.reference')}
                  labels={copyLabels(t('detail.reference'))}
                  mono
                  onCopy={() => setCopiedField('reference')}
                  value={reference}
                />
                <CopyableField
                  copied={copiedField === 'accountName'}
                  label={t('detail.accountName')}
                  labels={copyLabels(t('detail.accountName'))}
                  onCopy={() => setCopiedField('accountName')}
                  value={payout.bankAccountName}
                />
                <CopyableField
                  copied={copiedField === 'iban'}
                  label={t('detail.iban')}
                  labels={copyLabels(t('detail.iban'))}
                  mono
                  onCopy={() => setCopiedField('iban')}
                  value={payout.bankAccountNumber}
                />

                <div className="grid gap-3 pt-3 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground">
                      {t('detail.createdAt')}
                    </div>
                    <div className="mt-0.5 text-sm tabular-nums text-foreground">
                      <time dateTime={payout.createdAt}>
                        {formatDateTime(payout.createdAt, i18n.language)}
                      </time>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-muted-foreground">
                      {t('detail.updatedAt')}
                    </div>
                    <div className="mt-0.5 text-sm tabular-nums text-foreground">
                      <time dateTime={payout.updatedAt}>
                        {formatDateTime(payout.updatedAt, i18n.language)}
                      </time>
                    </div>
                  </div>
                  {payout.approvedBy ? (
                    <div className="sm:col-span-2">
                      <div className="text-xs font-medium text-muted-foreground">
                        {t('detail.approvedBy')}
                      </div>
                      <div className="mt-0.5 text-sm font-medium text-foreground">
                        {formatUserName(payout.approvedBy)}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card data-testid="payout-history-card">
            <CardHeader>
              <CardTitle>{t('detail.historyCard')}</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <ol className="divide-y divide-border">
                {history.map((entry) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    key={entry.id}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <PayoutStatusBadge state={entry.state} />
                      <span className="text-muted-foreground">
                        {entry.changedBy
                          ? t('detail.historyBy', { name: formatUserName(entry.changedBy) })
                          : t('detail.historySystem')}
                      </span>
                    </div>
                    <time
                      className="text-xs tabular-nums text-muted-foreground"
                      dateTime={entry.createdAt}
                    >
                      {formatDateTime(entry.createdAt, i18n.language)}
                    </time>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6">
          <Card data-testid="payout-requester-card">
            <CardHeader>
              <CardTitle>{t('detail.requesterCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 pt-0 text-sm">
              <div>
                <div className="text-xs font-medium text-muted-foreground">
                  {t('detail.requesterName')}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {canReadUser ? (
                    <Link
                      className="font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline"
                      params={{ userId: String(payout.requestedBy.id) }}
                      state={breadcrumbLinkState(userTrail)}
                      to="/users/$userId"
                    >
                      {requesterName}
                    </Link>
                  ) : (
                    <span className="font-medium text-foreground">{requesterName}</span>
                  )}
                  {requesterAccount?.deleted ? (
                    <Badge variant="destructive">{t('detail.deletedBadge')}</Badge>
                  ) : requesterAccount && !requesterAccount.active ? (
                    <Badge variant="neutral">{t('detail.inactiveBadge')}</Badge>
                  ) : null}
                </div>
              </div>

              {canReadBalance && liveBalanceState !== 'hidden' ? (
                <div className="grid gap-2 border-t border-border pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t('detail.liveBalance')}
                    </span>
                    {liveBalanceState === 'loading' ? (
                      <Skeleton className="h-5 w-20" />
                    ) : liveBalanceState === 'error' ? (
                      <span className="text-xs text-destructive">{t('detail.balanceError')}</span>
                    ) : liveBalanceCents !== undefined ? (
                      <span className="font-semibold">
                        <Money cents={liveBalanceCents} locale={locale} />
                      </span>
                    ) : null}
                  </div>
                  {payout.status === 'CREATED' &&
                  liveBalanceState === 'loaded' &&
                  liveBalanceCents !== undefined ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {t('detail.projectedBalance')}
                      </span>
                      <span className="font-medium">
                        <Money cents={liveBalanceCents - amountCents} locale={locale} />
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {hasAnyAction ? (
            <Card data-testid="payout-actions-card">
              <CardHeader>
                <CardTitle>{t('detail.actionsCard')}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2.5 pt-0">
                {eligibility.canApprove ? (
                  <Button
                    disabled={eligibility.approveDisabled || busyAction !== null}
                    onClick={() => setConfirmAction('approve')}
                    type="button"
                    variant="primary"
                  >
                    <CheckCircle2 aria-hidden="true" className="size-4" />
                    {t('actions.approve')}
                  </Button>
                ) : null}

                {eligibility.canDeny ? (
                  <Button
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('deny')}
                    type="button"
                    variant="outline"
                  >
                    <XCircle aria-hidden="true" className="size-4 text-destructive" />
                    {t('actions.deny')}
                  </Button>
                ) : null}

                {eligibility.canCancel ? (
                  <Button
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('cancel')}
                    type="button"
                    variant="outline"
                  >
                    {t('actions.cancel')}
                  </Button>
                ) : null}

                {eligibility.canDownloadPdf ? (
                  <Button
                    disabled={pdf.pending}
                    onClick={() => void pdf.download(payout.id)}
                    type="button"
                    variant="outline"
                  >
                    <Download aria-hidden="true" className="size-4" />
                    {pdf.pending ? t('actions.downloadingPdf') : t('actions.downloadPdf')}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <ConfirmPayoutActionDialog
        action={confirmAction}
        busy={busyAction !== null}
        liveBalanceCents={liveBalanceState === 'loaded' ? liveBalanceCents : undefined}
        onConfirm={(action) => void handleConfirm(action)}
        onOpenChange={(open) => {
          if (!open && busyAction === null) setConfirmAction(null);
        }}
        payout={payout}
      />
    </div>
  );
}
