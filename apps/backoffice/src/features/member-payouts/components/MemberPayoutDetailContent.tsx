import {
  formatPayoutReference,
  groupIban,
  sortStatusHistory,
  type PayoutErrorKey,
  type PayoutPdfControl,
  type PayoutRequestResponse,
  type UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableField,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Ban, CheckCircle2, Download, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import {
  DetailColumns,
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import {
  formatDateTime,
  formatUserName,
  getPayoutActionEligibility,
} from '../hooks/member-payouts.pure';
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
  requesterAccount?: UserResponse;
  busyAction: PayoutConfirmAction | null;
  actionError: PayoutErrorKey | null;
  pdf: PayoutPdfControl;
  onAction: (action: PayoutConfirmAction) => Promise<PayoutErrorKey | null>;
}

interface Confirming {
  action: PayoutConfirmAction;
  seenCents: number;
  refused: boolean;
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
    <DetailPage
      badge={<Skeleton className="h-6 w-20 rounded-full" />}
      breadcrumb={<BackofficeBreadcrumb fallback={fallback} isLoading />}
      busy
      data-testid="member-payout-detail-loading"
      title={<DetailTitleSkeleton label={t('title')} />}
    >
      <DetailColumns
        railLabel={t('detail.requesterCard')}
        rail={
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
            </CardContent>
          </Card>
        }
      >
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
      </DetailColumns>
    </DetailPage>
  );
}

export function MemberPayoutDetailContent(props: MemberPayoutDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const [copiedField, setCopiedField] = useState<'reference' | 'accountName' | 'iban' | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);

  const fallbackCrumb: BreadcrumbCrumb = { label: t('title'), to: '/member-payouts' };

  if (props.state === 'loading') {
    return <DetailLoadingFrame fallback={fallbackCrumb} />;
  }

  if (props.state === 'noAccess') {
    return (
      <DetailPageUnavailable
        back={
          <Button asChild variant="outline">
            <Link to="/member-payouts">{t('actions.backToList')}</Link>
          </Button>
        }
        breadcrumb={<BackofficeBreadcrumb current={t('title')} fallback={fallbackCrumb} />}
        description={t('detail.noAccessDescription')}
        title={t('detail.noAccessTitle')}
      />
    );
  }

  if (props.state === 'notFound') {
    return (
      <DetailPageUnavailable
        back={
          <Button asChild variant="outline">
            <Link to="/member-payouts">{t('actions.backToList')}</Link>
          </Button>
        }
        breadcrumb={<BackofficeBreadcrumb current={t('detail.notFoundTitle')} fallback={fallbackCrumb} />}
        description={t('detail.notFoundDescription')}
        title={t('detail.notFoundTitle')}
      />
    );
  }

  if (props.state === 'failed') {
    return (
      <DetailPageFailed
        breadcrumb={<BackofficeBreadcrumb current={t('title')} fallback={fallbackCrumb} />}
        message={t('detail.loadError')}
        onRetry={props.onRetry}
        title={t('title')}
      />
    );
  }

  const {
    payout,
    trail,
    canUpdateAll,
    canUpdateOwn,
    isOwnRequest,
    canReadUser,
    requesterAccount,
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
    amountCents,
  });

  const allowed: Record<PayoutConfirmAction, boolean> = {
    approve: eligibility.canApprove,
    deny: eligibility.canDeny,
    cancel: eligibility.canCancel,
  };
  if (confirming && !allowed[confirming.action]) setConfirming(null);

  const userTrail = extendBreadcrumbTrail(trail, {
    label: reference,
    to: '/member-payouts/$payoutId',
    params: { payoutId: String(payout.id) },
  });

  function copyLabels(label: string) {
    return {
      copy: t('actions.copy'),
      copied: t('actions.copied'),
      copyField: t('actions.copyField', { label }),
    };
  }

  function startConfirming(action: PayoutConfirmAction) {
    setConfirming({ action, seenCents: amountCents, refused: false });
  }

  async function handleConfirm(action: PayoutConfirmAction) {
    const error = await onAction(action);
    setConfirming((current) =>
      current && error === 'amountChanged' ? { ...current, refused: true } : null,
    );
  }

  const actions: DetailAction[] = [
    ...(eligibility.canDownloadPdf
      ? [
          {
            id: 'download-pdf',
            label: t('actions.downloadPdf'),
            icon: Download,
            tone: 'safe' as const,
            disabled: pdf.pending,
            onSelect: () => void pdf.download(payout.id),
          },
        ]
      : []),
    ...(eligibility.canApprove
      ? [
          {
            id: 'approve',
            label: t('actions.approve'),
            icon: CheckCircle2,
            tone: 'primary' as const,
            disabled: busyAction !== null,
            onSelect: () => startConfirming('approve'),
          },
        ]
      : []),
    ...(eligibility.canDeny
      ? [
          {
            id: 'deny',
            label: t('actions.deny'),
            icon: XCircle,
            tone: 'destructive' as const,
            disabled: busyAction !== null,
            onSelect: () => startConfirming('deny'),
          },
        ]
      : []),
    ...(eligibility.canCancel
      ? [
          {
            id: 'cancel',
            label: t('actions.cancel'),
            icon: Ban,
            tone: 'destructive' as const,
            disabled: busyAction !== null,
            onSelect: () => startConfirming('cancel'),
          },
        ]
      : []),
  ];

  return (
    <DetailPage
      actions={actions}
      badge={<PayoutStatusBadge state={payout.status} />}
      breadcrumb={<BackofficeBreadcrumb current={reference} fallback={fallbackCrumb} proofMask />}
      data-testid="member-payout-detail-ready"
      status={pdf.pending ? t('actions.downloadingPdf') : undefined}
      title={<span data-proof-mask="fixed">{reference}</span>}
    >
      {actionError && !confirming ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${actionError}`)}
        </Alert>
      ) : null}

      {pdf.error ? (
        <Alert role="alert" variant="destructive">
          {t(`errors.${pdf.error}`)}
        </Alert>
      ) : null}

      {payout.status === 'CREATED' && requesterAccount?.deleted ? (
        <Alert role="alert" variant="destructive">
          {t('detail.deletedWarning')}
        </Alert>
      ) : null}

      {!requesterAccount?.deleted && eligibility.nothingToPayOut ? (
        <Alert role="alert" variant="warning">
          {t('detail.nothingToPayOutWarning')}
        </Alert>
      ) : null}

      {payout.status === 'CREATED' && payout.closeAccount ? (
        <Alert variant="warning">{t('detail.closesAccount')}</Alert>
      ) : null}

      <DetailColumns
        railLabel={t('detail.requesterCard')}
        rail={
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
            </CardContent>
          </Card>
        }
      >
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
                proofMask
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
                value={groupIban(payout.bankAccountNumber)}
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
      </DetailColumns>

      <ConfirmPayoutActionDialog
        action={confirming?.action ?? null}
        amountChanged={
          confirming !== null && (confirming.refused || confirming.seenCents !== amountCents)
        }
        busy={busyAction !== null}
        onConfirm={(action) => void handleConfirm(action)}
        onOpenChange={(open) => {
          if (!open && busyAction === null) setConfirming(null);
        }}
        payout={payout}
      />
    </DetailPage>
  );
}
