import type { BasePaymentRequestResponse, UserResponse } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Ban, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import {
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import {
  effectiveStatus,
  formatDateTime,
  formatUserName,
  settlement,
} from '../hooks/payment-requests.pure';
import type { RequestAction } from './ActionDialogs';
import { PaymentRequestStatusBadge } from './PaymentRequestStatusBadge';
import { RefreshFailed } from './RefreshFailed';
import { ShareLink } from './ShareLink';

export type AccountState = 'unavailable' | 'loading' | 'error' | 'loaded';

export interface PaymentRequestDetailReadyProps {
  state: 'ready';
  request: BasePaymentRequestResponse;
  canUpdate: boolean;
  accountState: AccountState;
  account?: UserResponse;
  notice?: ReactNode;
  onAction: (action: RequestAction, trigger?: HTMLButtonElement) => void;
  onRetryAccount: () => void;
  refreshFailed?: boolean;
  onRetryRefresh?: () => void;
}

export type PaymentRequestDetailContentProps =
  | PaymentRequestDetailReadyProps
  | { state: 'loading' | 'notFound' | 'noAccess' | 'maintenance' | 'notEnabled' }
  | { state: 'failed'; onRetry: () => void };

const FIELDS = [
  'beneficiary',
  'amount',
  'description',
  'creator',
  'createdAt',
  'expiresAt',
  'updatedAt',
  'version',
  'reference',
] as const;

const FIELD_GRID = 'grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 py-2.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex min-h-6 flex-wrap items-center gap-2 break-words text-sm font-medium">
        {children}
      </dd>
    </div>
  );
}

export function PaymentRequestDetailContent(props: PaymentRequestDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const fallback: BreadcrumbCrumb = { label: t('title'), to: '/payment-requests' };
  const back = (
    <Button asChild variant="outline">
      <Link to="/payment-requests">{t('actions.backToList')}</Link>
    </Button>
  );

  if (props.state === 'loading') {
    return (
      <DetailPage
        breadcrumb={<BackofficeBreadcrumb fallback={fallback} isLoading />}
        busy
        title={<DetailTitleSkeleton label={t('title')} />}
        badge={<Skeleton className="h-6 w-20 rounded-full" />}
      >
        <Card data-testid="payment-request-card">
          <CardHeader>
            <CardTitle>{t('detail.requestCard')}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <dl className={FIELD_GRID}>
              {FIELDS.map((field) => (
                <Field key={field} label={t(`detail.${field}`)}>
                  <Skeleton className="h-5 w-40" />
                </Field>
              ))}
            </dl>
            <div className="mt-3 border-t border-border pt-1">
              <div className="flex items-center justify-between gap-2 py-2.5">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    {t('share.label')}
                  </div>
                  <Skeleton className="mt-0.5 h-5 w-64" />
                </div>
                <Skeleton className="h-8 w-20" />
              </div>
            </div>
          </CardContent>
        </Card>
      </DetailPage>
    );
  }

  if (props.state !== 'ready') {
    const breadcrumb = <BackofficeBreadcrumb current={t('title')} fallback={fallback} />;

    if (props.state === 'maintenance') {
      return (
        <div className="grid gap-4">
          {breadcrumb}
          <MaintenanceNotice />
        </div>
      );
    }

    if (props.state === 'failed') {
      return (
        <DetailPageFailed
          breadcrumb={breadcrumb}
          message={t('detail.loadError')}
          onRetry={props.onRetry}
          title={t('title')}
        />
      );
    }

    if (props.state === 'notEnabled') {
      return (
        <DetailPageUnavailable
          back={back}
          breadcrumb={breadcrumb}
          description={t('notEnabled.description')}
          title={t('notEnabled.title')}
        />
      );
    }

    const notFound = props.state === 'notFound';
    return (
      <DetailPageUnavailable
        back={back}
        breadcrumb={breadcrumb}
        description={t(notFound ? 'detail.notFoundDescription' : 'noAccess.description')}
        title={t(notFound ? 'detail.notFoundTitle' : 'noAccess.title')}
      />
    );
  }

  const {
    request,
    canUpdate,
    accountState,
    account,
    notice,
    onAction,
    onRetryAccount,
    refreshFailed = false,
    onRetryRefresh,
  } = props;
  const status = effectiveStatus(request);
  const name = formatUserName(request.for);
  const settled = settlement(request);
  const pending = status === 'PENDING';
  const accountDeleted = accountState === 'loaded' && Boolean(account?.deleted);
  const canMarkPaid = pending && canUpdate && accountState !== 'error' && !accountDeleted;
  const actions: DetailAction[] = [
    ...(canMarkPaid
      ? [
          {
            id: 'markPaid',
            label: t('actions.markPaid'),
            icon: CheckCircle2,
            tone: 'primary' as const,
            disabled: accountState === 'loading',
            onSelect: (trigger: HTMLButtonElement) => onAction('markPaid', trigger),
          },
        ]
      : []),
    ...(pending && canUpdate
      ? [
          {
            id: 'cancel',
            label: t('actions.cancel'),
            icon: Ban,
            tone: 'destructive' as const,
            onSelect: (trigger: HTMLButtonElement) => onAction('cancel', trigger),
          },
        ]
      : []),
  ];

  let accountWarning: ReactNode = null;
  if (pending && canUpdate) {
    if (accountState === 'error') {
      accountWarning = (
        <Alert role="alert" variant="warning">
          <div className="flex flex-wrap items-center gap-3">
            <span>{t('detail.accountError')}</span>
            <Button onClick={onRetryAccount} size="sm" type="button" variant="outline">
              {t('actions.retry')}
            </Button>
          </div>
        </Alert>
      );
    } else if (accountDeleted) {
      accountWarning = <Alert variant="warning">{t('detail.deletedHint')}</Alert>;
    }
  }

  return (
    <DetailPage
      actions={actions}
      badge={<PaymentRequestStatusBadge status={status} />}
      breadcrumb={<BackofficeBreadcrumb current={name} fallback={fallback} />}
      title={name}
    >
      {accountWarning}

      {refreshFailed && onRetryRefresh ? (
        <RefreshFailed message={t('detail.refreshError')} onRetry={onRetryRefresh} />
      ) : null}

      {notice}

      {status === 'EXPIRED' ? <Alert variant="info">{t('detail.expiredHint')}</Alert> : null}

      <Card data-testid="payment-request-card">
        <CardHeader>
          <CardTitle>{t('detail.requestCard')}</CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <dl className={FIELD_GRID}>
            <Field label={t('detail.beneficiary')}>
              <span>{name}</span>
              {account?.deleted ? (
                <Badge variant="destructive">{t('detail.deletedBadge')}</Badge>
              ) : account && !account.active ? (
                <Badge variant="neutral">{t('detail.inactiveBadge')}</Badge>
              ) : null}
            </Field>
            <Field label={t('detail.amount')}>
              <Money cents={request.amount.amount} locale={locale} />
            </Field>
            <Field label={t('detail.description')}>
              {request.description || t('detail.noDescription')}
            </Field>
            <Field label={t('detail.creator')}>{formatUserName(request.createdBy)}</Field>
            <Field label={t('detail.createdAt')}>
              <time dateTime={request.createdAt}>
                {formatDateTime(request.createdAt, i18n.language)}
              </time>
            </Field>
            <Field label={t('detail.expiresAt')}>
              <time dateTime={request.expiresAt}>
                {formatDateTime(request.expiresAt, i18n.language)}
              </time>
            </Field>
            <Field label={t('detail.updatedAt')}>
              <time dateTime={request.updatedAt}>
                {formatDateTime(request.updatedAt, i18n.language)}
              </time>
            </Field>
            <Field label={t('detail.version')}>{request.version ?? '-'}</Field>
            <Field label={t('detail.reference')}>
              <span className="break-all font-mono" data-proof-mask="">
                {request.uuid}
              </span>
            </Field>
          </dl>

          {settled || request.cancelledAt ? (
            <div className="mt-3 border-t border-border pt-3 text-sm">
              <p className="font-semibold">
                {settled === 'online'
                  ? t('detail.paidOnline')
                  : settled === 'marked' && request.fulfilledBy
                    ? t('detail.markedPaid', { name: formatUserName(request.fulfilledBy) })
                    : request.cancelledBy
                      ? t('detail.cancelledBy', { name: formatUserName(request.cancelledBy) })
                      : t('detail.cancelled')}
              </p>
              <p className="tabular-nums text-muted-foreground">
                <time dateTime={request.paidAt ?? request.cancelledAt ?? undefined}>
                  {formatDateTime(request.paidAt ?? request.cancelledAt, i18n.language)}
                </time>
              </p>
            </div>
          ) : null}

          {pending ? (
            <div className="mt-3 border-t border-border pt-1">
              <ShareLink uuid={request.uuid} />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </DetailPage>
  );
}
