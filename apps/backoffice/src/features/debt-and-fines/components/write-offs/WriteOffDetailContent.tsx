import type { WriteOffResponse } from '@sudosos/api';
import {
  Alert,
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
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../../layouts/BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../../layouts/breadcrumb.pure';
import {
  formatDateTime,
  formatUserName,
  moneyLocale,
  type DebtErrorKey,
} from '../../hooks/debt.pure';
import { useScreenCrumb } from '../../hooks/useScreenCrumb';
import { formatWriteOffNumber } from './write-off.pure';

export type WriteOffDetailContentProps =
  | { state: 'loading' | 'notFound' | 'noAccess' }
  | { state: 'failed'; onRetry: () => void }
  | {
      state: 'ready';
      writeOff: WriteOffResponse;
      trail: readonly BreadcrumbCrumb[];
      canOpenTransfer: boolean;
      pdfPending: boolean;
      pdfError: DebtErrorKey | null;
      onDownloadPdf: () => void;
    };

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="flex min-h-7 items-center">{children}</dd>
    </div>
  );
}

export function WriteOffDetailContent(props: WriteOffDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const fallback = useScreenCrumb('write-offs', 'history');

  if (props.state === 'notFound' || props.state === 'noAccess') {
    const title = t(`writeOffs.detail.${props.state}.title`);
    return (
      <div className="grid gap-4">
        <BackofficeBreadcrumb current={title} fallback={fallback} />
        <Card>
          <CardContent className="p-8">
            <EmptyState
              action={
                <Button asChild variant="outline">
                  <Link search={fallback.search as never} to={fallback.to}>
                    {t('writeOffs.detail.backToList')}
                  </Link>
                </Button>
              }
              description={t(`writeOffs.detail.${props.state}.description`)}
              title={title}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const ready = props.state === 'ready' ? props : null;
  const number = ready ? formatWriteOffNumber(ready.writeOff.id) : undefined;
  const title = number ?? t('writeOffs.detail.title');

  function transferLink({ writeOff, trail, canOpenTransfer }: NonNullable<typeof ready>) {
    if (!writeOff.transfer) return <span className="text-muted-foreground">-</span>;
    const label = `#${writeOff.transfer.id}`;
    if (!canOpenTransfer) {
      return (
        <span className="tabular-nums" data-proof-mask="compact">
          {label}
        </span>
      );
    }
    return (
      <Link
        className="font-medium tabular-nums text-accent-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        params={{ transferId: String(writeOff.transfer.id) }}
        state={breadcrumbLinkState(
          extendBreadcrumbTrail(trail, {
            label: title,
            to: '/write-offs/$writeOffId',
            params: { writeOffId: String(writeOff.id) },
          }),
        )}
        to="/transactions-transfers/transfers/$transferId"
      >
        <span data-proof-mask="compact">{label}</span>
      </Link>
    );
  }

  return (
    <div
      aria-busy={props.state === 'loading' || undefined}
      className="grid gap-6"
      data-testid={`write-off-detail-${props.state}`}
    >
      <div className="grid gap-2">
        <BackofficeBreadcrumb
          current={props.state === 'loading' ? undefined : title}
          fallback={fallback}
          isLoading={props.state === 'loading'}
          proofMask={Boolean(number)}
        />
        <PageHeader
          actions={
            props.state === 'failed' ? undefined : (
              <Button
                disabled={!ready || ready.pdfPending}
                onClick={ready?.onDownloadPdf}
                type="button"
                variant="outline"
              >
                <Download aria-hidden="true" className="size-4" />
                {t(ready?.pdfPending ? 'common.downloading' : 'common.downloadPdf')}
              </Button>
            )
          }
          title={number ? <span data-proof-mask="fixed">{number}</span> : title}
        />
      </div>
      {ready?.pdfError ? (
        <Alert variant="destructive">{t(`errors.${ready.pdfError}`)}</Alert>
      ) : null}
      <Card data-testid="write-off-card">
        <CardHeader>
          <CardTitle>{t('writeOffs.detail.card')}</CardTitle>
        </CardHeader>
        <CardContent>
          {props.state === 'failed' ? (
            <div className="flex flex-col items-start gap-4">
              <Alert className="w-full" variant="destructive">
                {t('writeOffs.detail.loadError')}
              </Alert>
              <Button onClick={props.onRetry} type="button" variant="outline">
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Field label={t('writeOffs.table.person')}>
                {ready ? (
                  <span className="font-medium">{formatUserName(ready.writeOff.to)}</span>
                ) : (
                  <Skeleton className="h-5 w-36" />
                )}
              </Field>
              <Field label={t('writeOffs.table.amount')}>
                {ready ? (
                  <Money
                    className="text-lg font-bold"
                    cents={ready.writeOff.amount.amount}
                    locale={moneyLocale(i18n.language)}
                  />
                ) : (
                  <Skeleton className="h-6 w-20" />
                )}
              </Field>
              <Field label={t('writeOffs.table.date')}>
                {ready ? (
                  <time className="tabular-nums" dateTime={ready.writeOff.createdAt}>
                    {formatDateTime(ready.writeOff.createdAt, i18n.language)}
                  </time>
                ) : (
                  <Skeleton className="h-5 w-36" />
                )}
              </Field>
              <Field label={t('writeOffs.detail.transfer')}>
                {ready ? transferLink(ready) : <Skeleton className="h-5 w-16" />}
              </Field>
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
