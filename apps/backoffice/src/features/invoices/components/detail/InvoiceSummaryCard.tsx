import type { InvoiceResponse } from '@sudosos/api';
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, formatMoney, Money } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { dueDay, isoToDay } from '../../hooks/days.pure';
import { driftCents, isInvoiceOverdue, overdueDays } from '../../hooks/invoice-state.pure';
import { recipientName } from '../../hooks/recipient.pure';
import { linesFromEntries, vatTotals } from '../../hooks/vat.pure';
import { VatSummary } from '../VatSummary';

function formatDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00.000Z`));
}

export function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-5 items-center justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words tabular-nums">{children}</dd>
    </div>
  );
}

export interface InvoiceSummaryCardProps {
  invoice: InvoiceResponse;
  canLookUp: boolean;
  recipientTrail: readonly BreadcrumbCrumb[];
}

export function InvoiceSummaryCard({
  invoice,
  canLookUp,
  recipientTrail,
}: InvoiceSummaryCardProps) {
  const { t, i18n } = useTranslation();
  const name = recipientName(invoice.to);
  const drift = driftCents(invoice);
  const overdue = isInvoiceOverdue(invoice);

  return (
    <Card data-testid="invoice-summary-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('invoices.detail.summary.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pb-5 text-sm">
        {drift !== 0 ? (
          <Alert data-testid="invoice-drift" variant="warning">
            {t('invoices.detail.summary.drift', {
              difference: formatMoney(Math.abs(drift)),
              context: drift > 0 ? 'higher' : 'lower',
            })}
          </Alert>
        ) : null}
        <dl className="space-y-1.5">
          <SummaryRow label={t('invoices.recipient.label')}>
            {canLookUp ? (
              <Link
                className="font-medium text-accent-text underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                params={{ userId: String(invoice.to.id) }}
                state={breadcrumbLinkState(recipientTrail)}
                to="/users/$userId"
              >
                {name}
              </Link>
            ) : (
              name
            )}
          </SummaryRow>
          <SummaryRow label={t('invoices.detail.summary.customerNumber')}>
            <span data-proof-mask="compact">{invoice.to.id}</span>
          </SummaryRow>
          <SummaryRow label={t('invoices.detail.summary.sequenceNumber')}>
            <span data-proof-mask="compact">{invoice.id}</span>
          </SummaryRow>
          <SummaryRow label={t('invoices.detail.summary.issueDate')}>
            {formatDay(isoToDay(invoice.date), i18n.language)}
          </SummaryRow>
          <SummaryRow label={t('invoices.detail.summary.dueDate')}>
            <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
              <span>{formatDay(dueDay(invoice.date), i18n.language)}</span>
              {overdue ? (
                <Badge data-testid="invoice-overdue" variant="destructive">
                  {t('invoices.detail.summary.overdue', { count: overdueDays(invoice.date) })}
                </Badge>
              ) : null}
            </span>
          </SummaryRow>
          <SummaryRow label={t('invoices.detail.summary.status')}>
            {t(`invoices.states.${invoice.currentState.state}`)}
          </SummaryRow>
          <SummaryRow label={t('invoices.detail.summary.changedBy')}>
            {recipientName(invoice.currentState.changedBy)}
          </SummaryRow>
          {invoice.transfer ? (
            <SummaryRow label={t('invoices.detail.summary.transfer')}>
              <Money cents={invoice.transfer.amountInclVat.amount} />
            </SummaryRow>
          ) : null}
          {invoice.creditTransfer ? (
            <SummaryRow label={t('invoices.detail.summary.reversal')}>
              <Money cents={invoice.creditTransfer.amountInclVat.amount} />
            </SummaryRow>
          ) : null}
        </dl>
        <VatSummary totals={vatTotals(linesFromEntries(invoice.invoiceEntries))} />
      </CardContent>
    </Card>
  );
}
