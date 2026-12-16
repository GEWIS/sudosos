import {
  useTransactionDetail,
  useTransferDetail,
  type TransactionResponse,
  type TransferResponse,
} from '@sudosos/api';
import { Alert, Button, Money, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { describeEntry, type LedgerEntry, type LedgerKey, type UnreadableEntry } from '../describe.pure';
import { useLedgerTranslation } from '../i18n';
import { entryLabel } from './LedgerRow';
import { PurchaseLines } from './PurchaseLines';

type Described = LedgerEntry | UnreadableEntry;

export interface LedgerEntryDetailProps {
  entryKey: LedgerKey;
  accountId: number;
  /** The described list row. Without it, a transfer is loaded by id. Purchases always load their lines. */
  entry?: LedgerEntry;
  /** Opens another entry (the purchase a card payment paid for). Without it that reference is plain text. */
  onOpenEntry?: (key: LedgerKey) => void;
  /** Time zone for displayed times. Defaults to the runtime's zone. */
  timeZone?: string;
}

function idOf(key: LedgerKey, prefix: 'transaction' | 'transfer'): number | undefined {
  if (!key.startsWith(`${prefix}-`)) return undefined;
  const id = Number(key.slice(prefix.length + 1));
  return Number.isInteger(id) ? id : undefined;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words whitespace-pre-wrap text-[15px]">{children}</dd>
    </div>
  );
}

function nonEmpty(value: string | undefined | null): string | undefined {
  return value == null || value.trim() === '' ? undefined : value;
}

function Skeletons({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-3">
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

function TransferFields({
  entry,
  transfer,
  formatDate,
  language,
  onOpenEntry,
}: {
  entry: LedgerEntry;
  language: string;
  transfer: TransferResponse;
  formatDate: (iso: string | undefined) => string | undefined;
  onOpenEntry?: (key: LedgerKey) => void;
}) {
  const t = useLedgerTranslation();
  const fields: ReactNode[] = [];
  const add = (label: string, value: ReactNode) =>
    fields.push(
      <Field key={label} label={label}>
        {value}
      </Field>,
    );

  switch (entry.kind) {
    case 'paymentRequest': {
      const request = transfer.paymentRequest;
      const description = nonEmpty(request?.description);
      if (description) add(t('detail.request'), description);
      add(t('detail.status'), t('detail.requestPaid'));
      break;
    }
    case 'cardPayment': {
      const transactionId = transfer.terminalPayment?.transactionId;
      if (transactionId == null) break;
      const text = t('detail.paidFor', { id: transactionId });
      add(
        t('detail.purchase'),
        onOpenEntry === undefined ? (
          text
        ) : (
          <Button variant="link" size="sm" onClick={() => onOpenEntry(`transaction-${transactionId}`)}>
            {text}
          </Button>
        ),
      );
      break;
    }
    case 'invoice': {
      const invoice = transfer.invoice;
      const reference = nonEmpty(invoice?.reference);
      const description = nonEmpty(invoice?.description);
      if (reference) add(t('detail.reference'), reference);
      if (description) add(t('detail.description'), description);
      if (invoice?.currentState?.state === 'DELETED') add(t('detail.status'), t('detail.reversed'));
      break;
    }
    case 'invoiceCredit': {
      const reference = nonEmpty(transfer.creditInvoice?.reference);
      if (reference) add(t('detail.invoice'), t('detail.invoiceReverses', { reference }));
      break;
    }
    case 'payout': {
      add(t('detail.status'), t('detail.paidOut'));
      const requested = formatDate(transfer.payoutRequest?.createdAt);
      if (requested) add(t('detail.requestedAt'), requested);
      break;
    }
    case 'sellerPayout': {
      const payout = transfer.sellerPayout;
      const reference = nonEmpty(payout?.reference);
      if (reference) add(t('detail.reference'), reference);
      const from = formatDate(payout?.startDate);
      const till = formatDate(payout?.endDate);
      if (from && till) add(t('detail.period'), t('detail.periodRange', { from, till }));
      break;
    }
    case 'finesWaived':
      add(
        t('detail.finesWaived'),
        <Money data-testid="waived-amount" data-cents={entry.cents} cents={entry.cents} locale={language} />,
      );
      break;
    case 'writeOff':
      add(t('detail.status'), t('detail.writeOff'));
      break;
    case 'inactivityFee':
      add(t('detail.status'), t('detail.inactivityFee'));
      break;
    case 'transferIn':
    case 'transferOut':
    case 'manualCredit':
    case 'manualDebit': {
      if (entry.counterparty) add(entry.kind === 'transferIn' ? t('detail.from') : t('detail.to'), entry.counterparty);
      const description = nonEmpty(transfer.description);
      const historicalAudit =
        entry.kind === 'manualCredit' &&
        /^PaymentRequest [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12} fulfilled externally by \d+: /i.test(description ?? '');
      if (description && !historicalAudit) add(t('detail.description'), description);
      break;
    }
    default:
      break;
  }
  return fields.length === 0 ? null : <dl className="grid gap-3">{fields}</dl>;
}

function Body({
  entry,
  transfer,
  transaction,
  language,
  timeZone,
  onOpenEntry,
}: {
  entry: Described;
  transfer?: TransferResponse;
  transaction?: TransactionResponse;
  language: string;
  timeZone?: string;
  onOpenEntry?: (key: LedgerKey) => void;
}) {
  const t = useLedgerTranslation();
  const formatDate = (iso: string | undefined) => {
    const date = iso === undefined ? undefined : new Date(iso);
    return date === undefined || Number.isNaN(date.getTime())
      ? undefined
      : date.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  };

  if (entry.kind === 'unreadable') {
    return (
      <div className="grid gap-2">
        <h2 className="text-lg font-semibold">{t('kind.unreadable')}</h2>
        <p className="text-sm text-muted-foreground">{t(`unreadable.${entry.reason}`)}</p>
        {formatDate(entry.date) ? <p className="text-sm">{formatDate(entry.date)}</p> : null}
      </div>
    );
  }

  const isPurchase = entry.kind === 'purchase' || entry.kind === 'purchaseForYou' || entry.kind === 'sale';
  const time = formatDate(entry.date);
  const showPointOfSale = isPurchase && Boolean(entry.pointOfSale);
  const showEnteredBy = entry.kind === 'purchaseForYou' && Boolean(entry.enteredBy);
  const hasDetails = Boolean(time) || showPointOfSale || showEnteredBy || entry.paidByCard === true;

  return (
    <div className="grid gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 break-words text-lg font-semibold">{entryLabel(entry, t)}</h2>
        <Money
          data-testid="detail-amount"
          data-cents={entry.cents}
          className="whitespace-nowrap text-lg"
          variant="delta"
          cents={entry.cents}
          locale={language}
        />
      </div>
      {hasDetails ? (
        <dl className="grid gap-3">
          {time ? (
            <Field label={t('detail.time')}>
              <time dateTime={entry.date}>{time}</time>
            </Field>
          ) : null}
          {showPointOfSale ? <Field label={t('detail.pointOfSale')}>{entry.pointOfSale}</Field> : null}
          {showEnteredBy ? <Field label={t('detail.enteredBy')}>{entry.enteredBy}</Field> : null}
          {entry.paidByCard ? <Field label={t('detail.payment')}>{t('paidByCard')}</Field> : null}
        </dl>
      ) : null}
      {transaction ? <PurchaseLines transaction={transaction} locale={language} /> : null}
      {transfer ? (
        <TransferFields
          entry={entry}
          transfer={transfer}
          formatDate={formatDate}
          language={language}
          onOpenEntry={onOpenEntry}
        />
      ) : null}
    </div>
  );
}

export function LedgerEntryDetail({ entryKey, accountId, entry, onOpenEntry, timeZone }: LedgerEntryDetailProps) {
  const t = useLedgerTranslation();
  const { i18n } = useTranslation();

  const transactionId = idOf(entryKey, 'transaction');
  const transferId = idOf(entryKey, 'transfer');
  const transactionQuery = useTransactionDetail(transactionId, accountId);
  const transferQuery = useTransferDetail(entry === undefined ? transferId : undefined, accountId);
  const query = transactionId !== undefined ? transactionQuery : transferQuery;

  if (transactionId === undefined && transferId === undefined) {
    return <Alert variant="info">{t('detail.notFound')}</Alert>;
  }
  const fromList = transactionId === undefined && entry !== undefined;
  if (!fromList && query.isPending) return <Skeletons label={t('detail.loading')} />;
  if (!fromList && query.isError) {
    return (
      <div className="grid gap-3">
        <Alert variant="destructive">{t('detail.error')}</Alert>
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t('detail.retry')}
        </Button>
      </div>
    );
  }
  if (!fromList && query.data === 'notFound') return <Alert variant="info">{t('detail.notFound')}</Alert>;

  const common = { language: i18n.language, timeZone, onOpenEntry };
  if (transactionId !== undefined) {
    const transaction = transactionQuery.data;
    if (!transaction || transaction === 'notFound') return <Alert variant="info">{t('detail.notFound')}</Alert>;
    const described = describeEntry({
      type: 'transaction',
      mutation: { ...transaction, value: transaction.totalPriceInclVat },
    }, accountId);
    return <Body entry={described} transaction={transaction} {...common} />;
  }
  const transfer = entry?.record ?? (transferQuery.data as TransferResponse);
  const described = entry ?? describeEntry({ type: 'transfer', mutation: transfer as TransferResponse }, accountId);
  return <Body entry={described} transfer={transfer as TransferResponse} {...common} />;
}
