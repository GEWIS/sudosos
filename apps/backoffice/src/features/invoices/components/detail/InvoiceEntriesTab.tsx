import type { BaseTransactionResponse, InvoiceEntryResponse, InvoiceResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  DataTable,
  formatMoney,
  Money,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { sortEntries } from '../../hooks/detail.pure';
import { linesFromEntries, vatTotals } from '../../hooks/vat.pure';
import { VatSummary } from '../VatSummary';

export type InvoiceSources =
  | { state: 'hidden' }
  | { state: 'loading' }
  | { state: 'failed'; onRetry: () => void }
  | { state: 'loaded'; transactions: readonly BaseTransactionResponse[] };

const CARD = 'flex min-w-0 shrink-0 flex-col overflow-hidden xl:max-h-full xl:min-h-0';
const CARD_BODY = 'flex flex-col p-0 xl:min-h-0';
const ROWS =
  'relative overflow-auto border-t border-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring xl:min-h-0';
const TABLE = 'overflow-visible rounded-none border-0';

function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(iso));
}

function RightHeader({ label }: { label: string }) {
  return <span className="block text-right">{label}</span>;
}

function SourcesCard({ sources }: { sources: InvoiceSources }) {
  const { t, i18n } = useTranslation();
  if (sources.state === 'hidden') return null;

  const columns: ColumnDef<BaseTransactionResponse>[] = [
    {
      id: 'date',
      header: t('invoices.detail.sources.date'),
      cell: ({ row }) => (
        <span className="block whitespace-nowrap">
          {row.original.createdAt ? formatDate(row.original.createdAt, i18n.language) : ''}
          <span className="block text-xs tabular-nums text-muted-foreground @lg:hidden">
            {`#${row.original.id}`}
          </span>
        </span>
      ),
    },
    {
      id: 'id',
      header: t('invoices.detail.sources.transaction'),
      cell: ({ row }) => <span className="tabular-nums">{`#${row.original.id}`}</span>,
    },
    {
      id: 'pointOfSale',
      header: t('invoices.detail.sources.pointOfSale'),
      cell: ({ row }) => row.original.pointOfSale.name,
    },
    {
      id: 'value',
      header: () => <RightHeader label={t('invoices.detail.sources.value')} />,
      cell: ({ row }) => (
        <span className="block text-right whitespace-nowrap">
          <Money cents={row.original.value.amount} />
        </span>
      ),
    },
  ];

  return (
    <Card className={cn('@container', CARD)}>
      <CardHeader className="shrink-0 pb-3">
        <CardTitle>{t('invoices.detail.sources.title')}</CardTitle>
      </CardHeader>
      <CardContent className={CARD_BODY}>
        {sources.state === 'loading' ? (
          <div aria-busy="true" className="space-y-2 border-t border-border px-5 py-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : sources.state === 'failed' ? (
          <div className="flex flex-col items-start gap-3 border-t border-border px-5 py-4">
            <Alert className="w-full" variant="destructive">
              {t('invoices.detail.sources.loadError')}
            </Alert>
            <Button onClick={sources.onRetry} size="sm" variant="outline">
              {t('invoices.actions.retry')}
            </Button>
          </div>
        ) : (
          <div
            aria-label={t('invoices.detail.sources.title')}
            className={ROWS}
            data-testid="invoice-sources-rows"
            role="region"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the rows scroll, so the keyboard must be able to reach them
            tabIndex={0}
          >
            <DataTable
              className={cn(TABLE, '@max-lg:[&_:is(th,td):nth-child(2)]:hidden')}
              columns={columns}
              data={sources.transactions as BaseTransactionResponse[]}
              dense
              emptyMessage={t('invoices.detail.sources.empty')}
              stickyHeader
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export interface InvoiceEntriesTabProps {
  invoice: InvoiceResponse;
  sources: InvoiceSources;
}

export function InvoiceEntriesTab({ invoice, sources }: InvoiceEntriesTabProps) {
  const { t } = useTranslation();

  const columns: ColumnDef<InvoiceEntryResponse>[] = [
    {
      id: 'description',
      header: t('invoices.detail.entries.description'),
      cell: ({ row }) => (
        <span className="block min-w-0 break-words">
          {row.original.description}
          <span className="block text-xs tabular-nums text-muted-foreground sm:hidden">
            {`${row.original.amount} × ${formatMoney(row.original.priceInclVat.amount)} · ${row.original.vatPercentage}%`}
          </span>
        </span>
      ),
    },
    {
      id: 'quantity',
      header: () => <RightHeader label={t('invoices.detail.entries.quantity')} />,
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">{row.original.amount}</span>
      ),
    },
    {
      id: 'vat',
      header: () => <RightHeader label={t('invoices.detail.entries.vat')} />,
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">{`${row.original.vatPercentage}%`}</span>
      ),
    },
    {
      id: 'unitPrice',
      header: () => <RightHeader label={t('invoices.detail.entries.unitPrice')} />,
      cell: ({ row }) => (
        <span className="block text-right whitespace-nowrap">
          <Money cents={row.original.priceInclVat.amount} />
        </span>
      ),
    },
    {
      id: 'total',
      header: () => <RightHeader label={t('invoices.detail.entries.total')} />,
      cell: ({ row }) => (
        <span className="block text-right whitespace-nowrap">
          <Money cents={row.original.priceInclVat.amount * row.original.amount} />
        </span>
      ),
    },
  ];

  return (
    <div
      className="relative flex flex-col gap-5 lg:min-h-0 lg:flex-1 lg:overflow-auto xl:overflow-visible"
      data-testid="invoice-entries-panel"
    >
      {invoice.currentState.state === 'DELETED' ? (
        <Alert className="shrink-0" variant="info">
          {t('invoices.detail.entries.snapshot')}
        </Alert>
      ) : null}
      <div
        className={cn(
          'flex shrink-0 flex-col gap-5 xl:grid xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] xl:items-start',
          sources.state !== 'hidden' && 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
        )}
      >
        <Card className={CARD}>
          <CardHeader className="shrink-0 pb-3">
            <CardTitle>{t('invoices.detail.entries.title')}</CardTitle>
          </CardHeader>
          <CardContent className={CARD_BODY}>
            <div
              aria-label={t('invoices.detail.entries.title')}
              className={ROWS}
              data-testid="invoice-entries-rows"
              role="region"
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the rows scroll, so the keyboard must be able to reach them
              tabIndex={0}
            >
              <DataTable
                className={cn(
                  TABLE,
                  'max-sm:[&_:is(th,td):nth-child(n+2):nth-child(-n+4)]:hidden',
                )}
                columns={columns}
                data={sortEntries(invoice.invoiceEntries)}
                dense
                emptyMessage={t('invoices.detail.entries.empty')}
                stickyHeader
              />
            </div>
            <div className="shrink-0 border-t border-border bg-muted/20 px-5 py-4">
              <div className="space-y-2 sm:ml-auto sm:max-w-sm">
                <p className="text-xs font-medium tracking-[0.02em] text-muted-foreground">
                  {t('invoices.vat.title')}
                </p>
                <VatSummary totals={vatTotals(linesFromEntries(invoice.invoiceEntries))} />
              </div>
            </div>
          </CardContent>
        </Card>
        <SourcesCard sources={sources} />
      </div>
    </div>
  );
}
