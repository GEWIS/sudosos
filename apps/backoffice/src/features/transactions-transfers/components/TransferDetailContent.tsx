import type { AuditLogEntryResponse, TransferResponse } from '@sudosos/api';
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
import { Download, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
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

function DetailSkeleton({ canDownloadPdf }: { canDownloadPdf: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="transfer-detail-skeleton">
      <PageHeader
        actions={canDownloadPdf ? <Skeleton className="h-10 w-38.5" /> : null}
        title={
          <>
            <span className="sr-only">{t('transferDetail.heading', { id: '' })}</span>
            <Skeleton aria-hidden="true" className="h-9 w-48" />
          </>
        }
      />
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
    </div>
  );
}

function TransferLink({ id }: { id: number }) {
  return (
    <Link
      className="text-accent-text underline-offset-4 hover:underline"
      params={{ transferId: String(id) }}
      to="/transactions-transfers/transfers/$transferId"
    >
      <span data-proof-mask="compact">#{id}</span>
    </Link>
  );
}

function SourceDetails({ transfer }: { transfer: TransferResponse }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const rows: Array<{ label: string; value: ReactNode }> = [];
  if (transfer.reversesId != null) {
    rows.push({ label: t('transferDetail.sourceReverses'), value: <TransferLink id={transfer.reversesId} /> });
  }
  if (transfer.reversedById != null) {
    rows.push({ label: t('transferDetail.sourceReversedBy'), value: <TransferLink id={transfer.reversedById} /> });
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
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href={`/backoffice/payment-requests/${transfer.paymentRequest.uuid}`}
        >
          <span data-proof-mask={transfer.paymentRequest.description ? undefined : ''}>
            {transfer.paymentRequest.description || transfer.paymentRequest.uuid}
          </span>
        </a>
      ),
    });
  }
  if (transfer.payoutRequest) {
    rows.push({
      label: t('transferDetail.sourcePayoutRequest'),
      value: (
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href={`/backoffice/member-payouts?payoutRequest=${transfer.payoutRequest.id}`}
        >
          <span data-proof-mask="compact">#{transfer.payoutRequest.id}</span>
        </a>
      ),
    });
  }
  if (transfer.sellerPayout) {
    rows.push({
      label: t('transferDetail.sourceSellerPayout'),
      value: (
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href={`/backoffice/seller-settlements?sellerPayout=${transfer.sellerPayout.id}`}
        >
          <span data-proof-mask="compact">#{transfer.sellerPayout.id}</span>{' '}
          {transfer.sellerPayout.reference}
        </a>
      ),
    });
  }
  if (transfer.invoice) {
    rows.push({
      label: t('transferDetail.sourceInvoice'),
      value: (
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href={`/backoffice/invoices/${transfer.invoice.id}`}
        >
          <span data-proof-mask="compact">#{transfer.invoice.id}</span> {transfer.invoice.reference}
        </a>
      ),
    });
  }
  if (transfer.creditInvoice) {
    rows.push({
      label: t('transferDetail.sourceCreditInvoice'),
      value: (
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href={`/backoffice/invoices/${transfer.creditInvoice.id}`}
        >
          <span data-proof-mask="compact">#{transfer.creditInvoice.id}</span>{' '}
          {transfer.creditInvoice.reference}
        </a>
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
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href={`/backoffice/write-offs/${transfer.writeOff.id}`}
        >
          <span data-proof-mask="compact">#{transfer.writeOff.id}</span>
        </a>
      ),
    });
  }
  if (transfer.inactiveAdministrativeCost) {
    rows.push({
      label: t('transferDetail.sourceInactiveCost'),
      value: (
        <a
          className="text-accent-text underline-offset-4 hover:underline"
          href="/backoffice/administrative-costs"
        >
          <span data-proof-mask="compact">#{transfer.inactiveAdministrativeCost.id}</span>
        </a>
      ),
    });
  }
  if (transfer.terminalPayment) {
    rows.push({
      label: t('transferDetail.sourceTerminalPayment'),
      value: transfer.terminalPayment.transactionId ? (
        <Link
          className="text-accent-text underline-offset-4 hover:underline"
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

  if (state === 'loading') return <DetailSkeleton canDownloadPdf={canDownloadPdf} />;
  if (state === 'notFound') {
    return (
      <div className="flex flex-col gap-4" data-testid="transfer-detail-not-found">
        <PageHeader title={t('detail.notFoundTitle')} />
        <EmptyState description={t('detail.notFoundDescription')} title={t('detail.notFoundTitle')} />
      </div>
    );
  }
  if (state === 'failed' || !transfer) {
    return (
      <div className="flex flex-col gap-4" data-testid="transfer-detail-failed">
        <PageHeader title={t('title')} />
        <Alert variant="destructive">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{t('transfers.loadError')}</span>
            <Button onClick={onRetry} size="sm" variant="outline">
              {t('actions.retry')}
            </Button>
          </div>
        </Alert>
      </div>
    );
  }

  const category = transferCategory(transfer);
  const showDelete = canDelete && canDeleteTransfer(transfer);
  const showPdf = canDownloadPdf && !isReversal(transfer);

  return (
    <div className="flex flex-col gap-4" data-testid="transfer-detail-ready">
      <PageHeader
        actions={
          showDelete || showPdf ? (
            <div className="flex flex-wrap items-center gap-2">
              {showPdf ? (
                <Button disabled={pdfPending} onClick={onDownloadPdf} variant="outline">
                  <Download aria-hidden="true" className="size-4" />
                  {pdfPending ? t('actions.downloading') : t('actions.downloadPdf')}
                </Button>
              ) : null}
              {showDelete ? (
                <Button onClick={onOpenDelete} variant="outline">
                  <Trash2 aria-hidden="true" className="size-4 text-destructive" />
                  {t('transferDetail.delete')}
                </Button>
              ) : null}
            </div>
          ) : null
        }
        title={
          <span data-proof-mask="fixed">{t('transferDetail.heading', { id: transfer.id })}</span>
        }
      />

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

      <SourceDetails transfer={transfer} />

      {canListAudit ? (
        <HistoryCard entries={auditEntries} names={historyNames} onRetry={onRetryAudit} state={auditState} />
      ) : null}
    </div>
  );
}
