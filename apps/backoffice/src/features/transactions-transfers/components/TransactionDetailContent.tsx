import type {
  AuditLogEntryResponse,
  BaseInvoiceResponse,
  PointOfSaleWithContainersResponse,
  TransactionResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Download, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
import { formatDateTime, formatEurosFromCents, userFullName } from '../../../lib/format.pure';
import { hasInvoicedRows } from '../hooks/correction.pure';
import type { HistoryNames } from '../hooks/history.pure';
import { HistoryCard, type HistoryState } from './HistoryCard';
import { SellerPayoutWarnings, type SellerPayoutWarningGroup } from './SellerPayoutWarnings';

export type TransactionDetailState = 'loading' | 'notFound' | 'failed' | 'loaded';
export type QueryState = 'idle' | 'loading' | 'error' | 'loaded';
export type PosRevisionState = 'idle' | 'loading' | 'notFound' | 'failed' | 'loaded';

export interface TransactionDetailContentProps {
  state: TransactionDetailState;
  transaction?: TransactionResponse;
  breadcrumb: ReactNode;
  trail: readonly BreadcrumbCrumb[];
  posRevisionState: PosRevisionState;
  posRevision?: PointOfSaleWithContainersResponse;
  invoicesState: QueryState;
  invoices: readonly BaseInvoiceResponse[];
  auditState: HistoryState;
  auditEntries: readonly AuditLogEntryResponse[];
  historyNames: HistoryNames;
  canOpenUsers: boolean;
  canListInvoices: boolean;
  canListAudit: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canDownloadPdf: boolean;
  pdfPending: boolean;
  pdfFailed: boolean;
  sellerPayoutWarnings: readonly SellerPayoutWarningGroup[];
  onDownloadPdf: () => void;
  onRetry: () => void;
  onRetryInvoices: () => void;
  onRetryAudit: () => void;
  onOpenCorrection: () => void;
  onOpenDelete: () => void;
}

const SUMMARY_GRID = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]';

function ScrollColumn({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div
      aria-label={label}
      className="relative flex min-w-0 flex-col gap-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring xl:min-h-0 xl:overflow-y-auto xl:rounded-2xl"
      data-testid={testId}
      role="region"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the column scrolls, so the keyboard must be able to reach it
      tabIndex={0}
    >
      {children}
    </div>
  );
}

function DetailColumns({ products, related }: { products: ReactNode; related: ReactNode | null }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  return (
    <div
      className={cn(
        'relative flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto xl:grid xl:grid-rows-[minmax(0,1fr)] xl:overflow-visible',
        related === null ? 'xl:grid-cols-[minmax(0,1fr)]' : 'xl:grid-cols-[minmax(0,1fr)_22rem]',
      )}
      data-testid="transaction-detail-columns"
    >
      <ScrollColumn label={t('transactionDetail.products')} testId="transaction-products-column">
        {products}
      </ScrollColumn>
      {related === null ? null : (
        <ScrollColumn label={t('transactionDetail.related')} testId="transaction-related-column">
          {related}
        </ScrollColumn>
      )}
    </div>
  );
}

function CardSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-3">
        <Skeleton className="h-4.5 w-36" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-2/3" />
      </CardContent>
    </Card>
  );
}

function DetailSkeleton({
  breadcrumb,
  canDownloadPdf,
  canUpdate,
  canDelete,
  relatedCards,
}: {
  breadcrumb: ReactNode;
  canDownloadPdf: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  relatedCards: number;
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
    ...(canUpdate
      ? [
          {
            id: 'correct',
            label: t('transactionDetail.correct'),
            icon: Pencil,
            tone: 'primary' as const,
            disabled: true,
            onSelect: () => undefined,
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            id: 'delete',
            label: t('transactionDetail.delete'),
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
      data-testid="transaction-detail-skeleton"
      fit
      status=""
      title={<DetailTitleSkeleton label={t('transactionDetail.heading', { id: '' })} />}
    >
      <Card className="shrink-0" data-testid="transaction-summary-card">
        <CardHeader className="pb-3">
          <Skeleton className="h-4.5 w-40" />
        </CardHeader>
        <CardContent className={SUMMARY_GRID}>
          {[0, 1, 2, 3, 4].map((item) => (
            <div className="flex flex-col gap-1" key={item}>
              <Skeleton className="h-4 w-20" />
              <Skeleton className={cn('w-32', item === 4 ? 'h-7' : 'h-6')} />
            </div>
          ))}
        </CardContent>
      </Card>
      <DetailColumns
        products={<CardSkeleton />}
        related={
          relatedCards === 0
            ? null
            : Array.from({ length: relatedCards }, (_, index) => <CardSkeleton key={index} />)
        }
      />
    </DetailPage>
  );
}

export function TransactionDetailContent({
  state,
  transaction,
  breadcrumb,
  trail,
  posRevisionState,
  invoicesState,
  invoices,
  auditState,
  auditEntries,
  historyNames,
  canOpenUsers,
  canListInvoices,
  canListAudit,
  canUpdate,
  canDelete,
  canDownloadPdf,
  pdfPending,
  pdfFailed,
  sellerPayoutWarnings,
  onDownloadPdf,
  onRetry,
  onRetryInvoices,
  onRetryAudit,
  onOpenCorrection,
  onOpenDelete,
}: TransactionDetailContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });

  if (state === 'loading') {
    return (
      <DetailSkeleton
        breadcrumb={breadcrumb}
        canDelete={canDelete}
        canDownloadPdf={canDownloadPdf}
        canUpdate={canUpdate}
        relatedCards={[canListInvoices, canListAudit].filter(Boolean).length}
      />
    );
  }
  if (state === 'notFound') {
    return (
      <DetailPageUnavailable
        back={
          <Button asChild variant="outline">
            <Link search={{ tab: 'transactions' }} to="/transactions-transfers">
              {t('actions.backToList')}
            </Link>
          </Button>
        }
        breadcrumb={breadcrumb}
        data-testid="transaction-detail-not-found"
        description={t('detail.notFoundDescription')}
        title={t('detail.notFoundTitle')}
      />
    );
  }
  if (state === 'failed' || !transaction) {
    return (
      <DetailPageFailed
        breadcrumb={breadcrumb}
        data-testid="transaction-detail-failed"
        message={t('transactions.loadError')}
        onRetry={onRetry}
        title={t('title')}
      />
    );
  }

  const invoiced = hasInvoicedRows(transaction);
  const revisionLoading = posRevisionState === 'loading';
  const showCorrect =
    canUpdate && !transaction.paidByTerminal && (revisionLoading || posRevisionState === 'loaded');
  const showDelete = canDelete && !transaction.paidByTerminal && !invoiced;
  const hasRelated = canListInvoices || canListAudit;
  const linkState = breadcrumbLinkState(
    extendBreadcrumbTrail(trail, {
      label: t('transactionDetail.heading', { id: transaction.id }),
      to: '/transactions-transfers/transactions/$transactionId',
      params: { transactionId: String(transaction.id) },
    }),
  );

  const sellerCards = transaction.subTransactions.map((sub) => (
    <Card key={sub.id} data-testid={`seller-card-${sub.container.id}`}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>
            {sub.container.name}{' '}
            <span className="text-sm font-normal normal-case text-muted-foreground">
              {t('transactionDetail.revision', {
                revision: sub.container.revision,
              })}
            </span>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{t('transactionDetail.seller')}</span>
            <Badge variant="neutral">{userFullName(sub.to)}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">{t('transactionDetail.product')}</th>
                <th className="py-2 pr-3 text-right font-medium">{t('transactionDetail.quantity')}</th>
                <th className="py-2 pr-3 text-right font-medium">{t('transactionDetail.unitPrice')}</th>
                <th className="py-2 pr-3 text-right font-medium">{t('transactionDetail.lineTotal')}</th>
                <th className="py-2 text-right font-medium">{t('transactionDetail.vat')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {sub.subTransactionRows.map((row) => (
                <tr key={row.id}>
                  <td className="py-2 pr-3 font-medium">{row.product.name}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{row.amount}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatEurosFromCents(row.product.priceInclVat.amount, i18n.language)}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <Money cents={row.totalPriceInclVat.amount} className="font-medium" locale={i18n.language} />
                  </td>
                  <td className="py-2 text-right tabular-nums">{row.product.vat.percentage}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 border-t border-border pt-3 text-sm">
          <span className="text-muted-foreground">{t('transactionDetail.sellerSubtotal')}</span>
          <Money cents={sub.totalPriceInclVat.amount} className="text-base font-bold" locale={i18n.language} />
        </div>
      </CardContent>
    </Card>
  ));

  const relatedCards = (
    <>
      {canListInvoices ? (
        <Card data-testid="transaction-invoices-card">
          <CardHeader className="pb-3">
            <CardTitle>{t('transactionDetail.invoices')}</CardTitle>
          </CardHeader>
          <CardContent>
            {invoicesState === 'loading' ? (
              <div aria-busy="true" className="flex flex-col gap-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-5 w-40" />
              </div>
            ) : invoicesState === 'error' ? (
              <Alert variant="destructive">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>{t('transactionDetail.invoicesLoadError')}</span>
                  <Button onClick={onRetryInvoices} size="sm" variant="outline">
                    {t('actions.retry')}
                  </Button>
                </div>
              </Alert>
            ) : invoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('transactionDetail.noInvoices')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {invoices.map((invoice) => (
                  <li className="flex flex-wrap items-center justify-between gap-2 text-sm" key={invoice.id}>
                    <Link
                      className="font-medium text-accent-text underline-offset-4 hover:underline"
                      params={{ invoiceId: String(invoice.id) }}
                      state={linkState}
                      to="/invoices/$invoiceId"
                    >
                      <span data-proof-mask="compact">
                        {t('transactionDetail.invoiceLink', {
                          id: invoice.id,
                        })}
                      </span>
                    </Link>
                    <span className="text-muted-foreground">{invoice.reference}</span>
                    <Badge variant="outline">{invoice.currentState.state}</Badge>
                    <Money cents={invoice.totalInclVat.amount} locale={i18n.language} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {canListAudit ? (
        <HistoryCard entries={auditEntries} names={historyNames} onRetry={onRetryAudit} state={auditState} />
      ) : null}
    </>
  );

  const actions: DetailAction[] = [
    ...(canDownloadPdf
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
    ...(showCorrect
      ? [
          {
            id: 'correct',
            label: t('transactionDetail.correct'),
            icon: Pencil,
            tone: 'primary' as const,
            disabled: revisionLoading,
            onSelect: onOpenCorrection,
          },
        ]
      : []),
    ...(showDelete
      ? [
          {
            id: 'delete',
            label: t('transactionDetail.delete'),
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
      data-testid="transaction-detail-ready"
      fit
      status={status}
      title={
        <span data-proof-mask="fixed">
          {t('transactionDetail.heading', { id: transaction.id })}
        </span>
      }
    >
      {pdfFailed ? <Alert className="shrink-0" variant="destructive">{t('pdfFailed')}</Alert> : null}
      <SellerPayoutWarnings warnings={sellerPayoutWarnings} />

      <Card className="shrink-0" data-testid="transaction-summary-card">
        <CardHeader className="pb-3">
          <CardTitle>{t('transactionDetail.summary')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className={SUMMARY_GRID}>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transactionDetail.date')}</dt>
              <dd>
                <time dateTime={transaction.createdAt}>{formatDateTime(transaction.createdAt, i18n.language)}</time>
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transactionDetail.buyer')}</dt>
              <dd>
                {canOpenUsers ? (
                  <Link
                    className="font-medium text-accent-text underline-offset-4 hover:underline"
                    params={{ userId: String(transaction.from.id) }}
                    state={linkState}
                    to="/users/$userId"
                  >
                    {userFullName(transaction.from)}
                  </Link>
                ) : (
                  userFullName(transaction.from)
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transactionDetail.cashier')}</dt>
              <dd>{transaction.createdBy ? userFullName(transaction.createdBy) : '—'}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transactionDetail.pointOfSale')}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span>{transaction.pointOfSale.name}</span>
                <Badge variant="outline">
                  {t('transactionDetail.revision', {
                    revision: transaction.pointOfSale.revision,
                  })}
                </Badge>
                {transaction.paidByTerminal ? <Badge variant="warning">{t('transactions.cardBadge')}</Badge> : null}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('transactionDetail.total')}</dt>
              <dd>
                <Money
                  cents={transaction.totalPriceInclVat.amount}
                  className="text-lg font-bold"
                  locale={i18n.language}
                />
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <DetailColumns products={sellerCards} related={hasRelated ? relatedCards : null} />
    </DetailPage>
  );
}
