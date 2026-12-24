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
  EmptyState,
  Money,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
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
  onAction: (action: RequestAction) => void;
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
      <div aria-busy="true" className="grid gap-6">
        <div className="grid gap-2">
          <BackofficeBreadcrumb fallback={fallback} isLoading />
          <PageHeader
            actions={<Skeleton className="h-6 w-20 rounded-full" />}
            title={t('title')}
          />
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <Card data-testid="payment-request-card">
            <CardHeader>
              <CardTitle>{t('detail.requestCard')}</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <dl className="grid gap-x-6 sm:grid-cols-2">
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
          <Card>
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
    );
  }

  if (props.state !== 'ready') {
    let body: ReactNode;
    if (props.state === 'maintenance') body = <MaintenanceNotice />;
    else if (props.state === 'notEnabled') {
      body = (
        <Card>
          <CardContent className="p-8">
            <EmptyState
              action={back}
              description={t('notEnabled.description')}
              title={t('notEnabled.title')}
            />
          </CardContent>
        </Card>
      );
    } else if (props.state === 'failed') {
      body = (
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
      );
    } else {
      const notFound = props.state === 'notFound';
      body = (
        <Card>
          <CardContent className="p-8">
            <EmptyState
              action={back}
              description={t(notFound ? 'detail.notFoundDescription' : 'noAccess.description')}
              title={t(notFound ? 'detail.notFoundTitle' : 'noAccess.title')}
            />
          </CardContent>
        </Card>
      );
    }
    return (
      <div className="grid gap-4">
        <BackofficeBreadcrumb current={t('title')} fallback={fallback} />
        {body}
      </div>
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
  const accountKnown =
    accountState === 'unavailable' || (accountState === 'loaded' && !account?.deleted);

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <BackofficeBreadcrumb current={name} fallback={fallback} />
        <PageHeader actions={<PaymentRequestStatusBadge status={status} />} title={name} />
      </div>

      {refreshFailed && onRetryRefresh ? (
        <RefreshFailed message={t('detail.refreshError')} onRetry={onRetryRefresh} />
      ) : null}

      {notice}

      {status === 'EXPIRED' ? <Alert variant="info">{t('detail.expiredHint')}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <Card data-testid="payment-request-card">
          <CardHeader>
            <CardTitle>{t('detail.requestCard')}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <dl className="grid gap-x-6 sm:grid-cols-2">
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

        {pending && canUpdate ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('detail.actionsCard')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5 pt-0">
              {accountKnown ? (
                <Button onClick={() => onAction('markPaid')} type="button">
                  {t('actions.markPaid')}
                </Button>
              ) : accountState === 'loading' ? (
                <Skeleton className="h-9 w-full" />
              ) : accountState === 'error' ? (
                <>
                  <Alert variant="warning">{t('detail.accountError')}</Alert>
                  <Button onClick={onRetryAccount} type="button" variant="outline">
                    {t('actions.retry')}
                  </Button>
                </>
              ) : (
                <Alert variant="warning">{t('detail.deletedHint')}</Alert>
              )}
              <Button onClick={() => onAction('cancel')} type="button" variant="outline">
                {t('actions.cancel')}
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
