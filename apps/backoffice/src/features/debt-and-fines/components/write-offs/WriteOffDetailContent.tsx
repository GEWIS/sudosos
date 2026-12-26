import type { WriteOffResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Money,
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
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../../lib/DetailPage';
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
    return (
      <DetailPageUnavailable
        back={
          <Button asChild variant="outline">
            <Link search={fallback.search as never} to={fallback.to}>
              {t('writeOffs.detail.backToList')}
            </Link>
          </Button>
        }
        breadcrumb={
          <BackofficeBreadcrumb current={t('writeOffs.detail.title')} fallback={fallback} />
        }
        data-testid={`write-off-detail-${props.state}`}
        description={t(`writeOffs.detail.${props.state}.description`)}
        title={t(`writeOffs.detail.${props.state}.title`)}
      />
    );
  }
  if (props.state === 'failed') {
    return (
      <DetailPageFailed
        breadcrumb={
          <BackofficeBreadcrumb current={t('writeOffs.detail.title')} fallback={fallback} />
        }
        data-testid="write-off-detail-failed"
        message={t('writeOffs.detail.loadError')}
        onRetry={props.onRetry}
        title={t('writeOffs.detail.title')}
      />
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

  const actions: DetailAction[] = [
    {
      id: 'download-pdf',
      label: t('common.downloadPdf'),
      icon: Download,
      tone: 'safe',
      disabled: !ready || ready.pdfPending,
      onSelect: () => ready?.onDownloadPdf(),
    },
  ];

  return (
    <DetailPage
      actions={actions}
      breadcrumb={
        <BackofficeBreadcrumb
          current={props.state === 'loading' ? undefined : title}
          fallback={fallback}
          isLoading={props.state === 'loading'}
          proofMask={Boolean(number)}
        />
      }
      busy={props.state === 'loading'}
      data-testid={`write-off-detail-${props.state}`}
      status={ready?.pdfPending ? t('common.downloading') : undefined}
      title={
        ready ? (
          <span data-proof-mask="fixed">{number}</span>
        ) : (
          <DetailTitleSkeleton label={title} />
        )
      }
    >
      {ready?.pdfError ? (
        <Alert variant="destructive">{t(`errors.${ready.pdfError}`)}</Alert>
      ) : null}
      <Card data-testid="write-off-card">
        <CardHeader>
          <CardTitle>{t('writeOffs.detail.card')}</CardTitle>
        </CardHeader>
        <CardContent>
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
        </CardContent>
      </Card>
    </DetailPage>
  );
}
