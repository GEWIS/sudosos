import type { AuditLogEntryResponse, TransferResponse } from '@sudosos/api';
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
import { Download, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import {
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import { formatDateOnly, formatDateTime, userFullName } from '../../../lib/format.pure';
import {
  canDeleteTransfer,
  isReversal,
  transferCategory,
  type TransferCategoryKey,
} from '../hooks/transferCategory.pure';
import type { HistoryNames } from '../hooks/history.pure';
import { HistoryCard, type HistoryState } from './HistoryCard';

export type TransferDetailState = 'loading' | 'notFound' | 'failed' | 'loaded';

export interface TransferDetailContentProps {
  state: TransferDetailState;
  transfer?: TransferResponse;
  breadcrumb: ReactNode;
  trail: readonly BreadcrumbCrumb[];
  auditState: HistoryState;
  auditEntries: readonly AuditLogEntryResponse[];
  historyNames: HistoryNames;
  canListAudit: boolean;
  canDelete: boolean;
  canDownloadPdf: boolean;
  pdfPending: boolean;
  pdfFailed: boolean;
  onDownloadPdf: () => void;
  onRetry: () => void;
  onRetryAudit: () => void;
  onOpenDelete: () => void;
}

function DetailSkeleton({
  breadcrumb,
  canDownloadPdf,
  canDelete,
}: {
  breadcrumb: ReactNode;
  canDownloadPdf: boolean;
  canDelete: boolean;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const actions: DetailAction[] = [
    ...(canDownloadPdf
      ? [
          {
            id: 'download-pdf',
            label: t('actions.downloadPdf'),
            icon: Download,
            tone: 'safe' as const,
            disabled: true,
            onSelect: () => undefined,
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            id: 'delete-transfer',
            label: t('transferDetail.delete'),
            icon: Trash2,
            tone: 'destructive' as const,
            disabled: true,
            onSelect: () => undefined,
          },
        ]
      : []),
  ];
  return (
    <DetailPage
      actions={actions}
      breadcrumb={breadcrumb}
      busy
      data-testid="transfer-detail-skeleton"
      status=""
      title={<DetailTitleSkeleton label={t('transferDetail.heading', { id: '' })} />}
    >
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-36" />
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div className="flex flex-col gap-1" key={item}>
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </CardContent>
      </Card>
    </DetailPage>
  );
}

function SourceDetails({
  transfer,
  trail,
}: {
  transfer: TransferResponse;
  trail: readonly BreadcrumbCrumb[];
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const linkProps = {
    className: 'text-accent-text underline-offset-4 hover:underline',
    state: breadcrumbLinkState(
      extendBreadcrumbTrail(trail, {
        label: t('transferDetail.heading', { id: transfer.id }),
        to: '/transactions-transfers/transfers/$transferId',
        params: { transferId: String(transfer.id) },
      }),
    ),
  };
  const transferLink = (id: number) => (
    <Link
      {...linkProps}
      params={{ transferId: String(id) }}
      to="/transactions-transfers/transfers/$transferId"
    >
      <span data-proof-mask="compact">#{id}</span>
    </Link>
  );
  const rows: Array<{ label: string; value: ReactNode }> = [];
  if (transfer.reversesId != null) {
    rows.push({ label: t('transferDetail.sourceReverses'), value: transferLink(transfer.reversesId) });
  }
  if (transfer.reversedById != null) {
    rows.push({ label: t('transferDetail.sourceReversedBy'), value: transferLink(transfer.reversedById) });
  }
  if (transfer.deposit) {
    rows.push({
      label: t('transferDetail.sourceDeposit'),
      value: (
        <span data-proof-mask="">
          #{transfer.deposit.id} ({transfer.deposit.stripeId})
        </span>
      ),
    });
  }
  if (transfer.paymentRequest) {
    rows.push({
      label: t('transferDetail.sourcePaymentRequest'),
      value: (
        <Link
          {...linkProps}
          params={{ uuid: transfer.paymentRequest.uuid }}
          to="/payment-requests/$uuid"
        >
          <span data-proof-mask={transfer.paymentRequest.description ? undefined : ''}>
            {transfer.paymentRequest.description || transfer.paymentRequest.uuid}
          </span>
        </Link>
      ),
    });
  }
  if (transfer.payoutRequest) {
    rows.push({
      label: t('transferDetail.sourcePayoutRequest'),
      value: (
        <Link
          {...linkProps}
          params={{ payoutId: String(transfer.payoutRequest.id) }}
          to="/member-payouts/$payoutId"
        >
          <span data-proof-mask="compact">#{transfer.payoutRequest.id}</span>
        </Link>
      ),
    });
  }
  if (transfer.sellerPayout) {
    rows.push({
      label: t('transferDetail.sourceSellerPayout'),
      value: (
        <Link
          {...linkProps}
          params={{ settlementId: String(transfer.sellerPayout.id) }}
          to="/seller-settlements/$settlementId"
        >
          <span data-proof-mask="compact">#{transfer.sellerPayout.id}</span>{' '}
          {transfer.sellerPayout.reference}
        </Link>
      ),
    });
  }
  if (transfer.invoice) {
    rows.push({
      label: t('transferDetail.sourceInvoice'),
      value: (
        <Link
          {...linkProps}
          params={{ invoiceId: String(transfer.invoice.id) }}
          to="/invoices/$invoiceId"
        >
          <span data-proof-mask="compact">#{transfer.invoice.id}</span> {transfer.invoice.reference}
        </Link>
      ),
    });
  }
  if (transfer.creditInvoice) {
    rows.push({
      label: t('transferDetail.sourceCreditInvoice'),
      value: (
        <Link
          {...linkProps}
          params={{ invoiceId: String(transfer.creditInvoice.id) }}
          to="/invoices/$invoiceId"
        >
          <span data-proof-mask="compact">#{transfer.creditInvoice.id}</span>{' '}
          {transfer.creditInvoice.reference}
        </Link>
      ),
    });
  }
  if (transfer.fine) {
    rows.push({
      label: t('transferDetail.sourceFine'),
      value: <span data-proof-mask="compact">#{transfer.fine.id}</span>,
    });
    if (transfer.fine.referenceDate) {
      rows.push({
        label: t('transferDetail.handoutDate'),
        value: (
          <time dateTime={transfer.fine.referenceDate}>
            {formatDateOnly(transfer.fine.referenceDate, i18n.language)}
          </time>
        ),
      });
    }
  }
  if (transfer.waivedFines) {
    rows.push({
      label: t('transferDetail.sourceWaivedFines'),
      value: (
        <span data-proof-mask="">
          {transfer.waivedFines.fines
            .map((fine) =>
              fine.referenceDate
                ? `#${fine.id} (${formatDateOnly(fine.referenceDate, i18n.language)})`
                : `#${fine.id}`,
            )
            .join(', ')}
        </span>
      ),
    });
  }
  if (transfer.writeOff) {
    rows.push({
      label: t('transferDetail.sourceWriteOff'),
      value: (
        <Link
          {...linkProps}
          params={{ writeOffId: String(transfer.writeOff.id) }}
          to="/write-offs/$writeOffId"
        >
          <span data-proof-mask="compact">#{transfer.writeOff.id}</span>
        </Link>
      ),
    });
  }
  if (transfer.inactiveAdministrativeCost) {
    rows.push({
      label: t('transferDetail.sourceInactiveCost'),
      value: (
        <Link {...linkProps} to="/administrative-costs">
          <span data-proof-mask="compact">#{transfer.inactiveAdministrativeCost.id}</span>
        </Link>
      ),
    });
  }
  if (transfer.terminalPayment) {
    rows.push({
      label: t('transferDetail.sourceTerminalPayment'),
      value: transfer.terminalPayment.transactionId ? (
        <Link
          {...linkProps}
          params={{ transactionId: String(transfer.terminalPayment.transactionId) }}
          to="/transactions-transfers/transactions/$transactionId"
        >
          <span data-proof-mask="">
            #{transfer.terminalPayment.id} →{' '}
            {t('transferDetail.paidTransaction', { id: transfer.terminalPayment.transactionId })}
          </span>
        </Link>
      ) : (
        <span data-proof-mask="compact">#{transfer.terminalPayment.id}</span>
      ),
    });
  }
  if (rows.length === 0) return null;
  return (
    <Card data-testid="transfer-source-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('transferDetail.source')}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div className="flex flex-col gap-1" key={row.label}>
              <dt className="text-xs font-medium text-muted-foreground">{row.label}</dt>
              <dd className="text-sm">{row.value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function categoryLabelKey(category: TransferCategoryKey): string {
  return `categories.${category}`;
}

export function TransferDetailContent({
  state,
  transfer,
  breadcrumb,
  trail,
  auditState,
  auditEntries,
  historyNames,
  canListAudit,
  canDelete,
  canDownloadPdf,
  pdfPending,
  pdfFailed,
  onDownloadPdf,
  onRetry,
  onRetryAudit,
  onOpenDelete,
}: TransferDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });

  if (state === 'loading') {
    return (
      <DetailSkeleton
        breadcrumb={breadcrumb}
        canDelete={canDelete}
        canDownloadPdf={canDownloadPdf}
      />
    );
  }
  if (state === 'notFound') {
    return (
      <DetailPageUnavailable
        back={
          <Button asChild variant="outline">
            <Link search={{ tab: 'transfers' }} to="/transactions-transfers">
              {t('actions.backToList')}
            </Link>
          </Button>
        }
        breadcrumb={breadcrumb}
        data-testid="transfer-detail-not-found"
        description={t('detail.notFoundDescription')}
        title={t('detail.notFoundTitle')}
      />
    );
  }
  if (state === 'failed' || !transfer) {
    return (
      <DetailPageFailed
        breadcrumb={breadcrumb}
        data-testid="transfer-detail-failed"
        message={t('transfers.loadError')}
        onRetry={onRetry}
        title={t('title')}
      />
    );
  }

  const category = transferCategory(transfer);
  const showDelete = canDelete && canDeleteTransfer(transfer);
  const showPdf = canDownloadPdf && !isReversal(transfer);

  const actions: DetailAction[] = [
    ...(showPdf
      ? [
          {
            id: 'download-pdf',
            label: t('actions.downloadPdf'),
            icon: Download,
            tone: 'safe' as const,
            disabled: pdfPending,
            onSelect: onDownloadPdf,
          },
        ]
      : []),
    ...(showDelete
      ? [
          {
            id: 'delete-transfer',
            label: t('transferDetail.delete'),
            icon: Trash2,
            tone: 'destructive' as const,
            onSelect: onOpenDelete,
          },
        ]
      : []),
  ];
  const status = pdfPending ? t('actions.downloading') : '';

  return (
    <DetailPage
      actions={actions}
      breadcrumb={breadcrumb}
      data-testid="transfer-detail-ready"
      status={status}
      title={
        <span data-proof-mask="fixed">{t('transferDetail.heading', { id: transfer.id })}</span>
      }
    >
      {pdfFailed ? <Alert variant="destructive">{t('pdfFailed')}</Alert> : null}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('transferDetail.summary')}</CardTitle>
            <Badge variant="neutral">{t(categoryLabelKey(category))}</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transferDetail.amount')}</dt>
              <dd>
                <Money cents={transfer.amountInclVat.amount} className="text-lg font-bold" locale={i18n.language} />
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transferDetail.from')}</dt>
              <dd>{transfer.from ? userFullName(transfer.from) : t('transfers.outside')}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transferDetail.to')}</dt>
              <dd>{transfer.to ? userFullName(transfer.to) : t('transfers.outside')}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transferDetail.date')}</dt>
              <dd>
                <time dateTime={transfer.createdAt}>{formatDateTime(transfer.createdAt, i18n.language)}</time>
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transferDetail.description')}</dt>
              <dd className="wrap-anywhere">{transfer.description}</dd>
            </div>
            {transfer.vat ? (
              <div className="flex flex-col gap-1">
                <dt className="text-xs font-medium text-muted-foreground">{t('transferDetail.vat')}</dt>
                <dd>{transfer.vat.percentage}%</dd>
              </div>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <SourceDetails trail={trail} transfer={transfer} />

      {canListAudit ? (
        <HistoryCard entries={auditEntries} names={historyNames} onRetry={onRetryAudit} state={auditState} />
      ) : null}
    </DetailPage>
  );
}
