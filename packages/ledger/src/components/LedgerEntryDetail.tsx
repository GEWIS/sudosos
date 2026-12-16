import {
  useTransactionDetail,
  useTransferDetail,
  type TransactionResponse,
  type TransferResponse,
} from '@sudosos/api';
import { Button, Skeleton, cn } from '@sudosos/ui';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { describeEntry, type LedgerEntry, type LedgerKey, type UnreadableEntry } from '../describe.pure';
import { useLedgerTranslation } from '../i18n';
import { entryAmountTone, entryLabel } from './LedgerRow';
import { AmountRow, moneyColumns, PurchaseLines } from './PurchaseLines';

type Described = LedgerEntry | UnreadableEntry;

export interface PurchaseReceipt {
  transaction: TransactionResponse;
  time?: string;
  pointOfSale?: string;
  enteredBy?: string;
}

export interface LedgerEntryDetailProps {
  entryKey: LedgerKey;
  accountId: number;
  entry?: LedgerEntry;
  onOpenEntry?: (key: LedgerKey) => void;
  renderPurchaseAction?: (receipt: PurchaseReceipt) => ReactNode;
  titleAs?: ComponentType<{ children: ReactNode; className: string }> | 'h2';
  timeZone?: string;
}

function idOf(key: LedgerKey, prefix: 'transaction' | 'transfer'): number | undefined {
  if (!key.startsWith(`${prefix}-`)) return undefined;
  const id = Number(key.slice(prefix.length + 1));
  return Number.isInteger(id) ? id : undefined;
}

function Field({ label, children, subdued = false }: { label: string; children: ReactNode; subdued?: boolean }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('wrap-anywhere whitespace-pre-wrap', subdued ? 'text-sm text-muted-foreground' : 'text-[15px]')}>{children}</dd>
    </div>
  );
}

function nonEmpty(value: string | undefined | null): string | undefined {
  return value == null || value.trim() === '' ? undefined : value;
}

function Skeletons() {
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-1/4" />
        <Skeleton className="h-6 w-24" />
      </div>
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

function TransferFields({
  entry,
  transfer,
  formatDate,
  onOpenEntry,
}: {
  entry: LedgerEntry;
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
          <Button variant="link" className="min-h-11" onClick={() => onOpenEntry(`transaction-${transactionId}`)}>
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
    case 'fine':
      if (entry.cents === 0) add(t('detail.status'), t('detail.fineZero'));
      add(t('detail.fineWhy'), t('detail.fineWhyText'));
      add(t('detail.fineAvoid'), t('detail.fineAvoidText'));
      add(t('detail.fineWaiver'), t('detail.fineWaiverText'));
      if (nonEmpty(transfer.description)) add(t('detail.fineDetails'), transfer.description);
      break;
    case 'finesWaived':
      add(t('detail.status'), t('detail.finesWaived'));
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
  return fields.length === 0 ? null : <dl className="grid gap-3 border-t border-border pt-4">{fields}</dl>;
}

function Body({
  entry,
  transfer,
  transaction,
  heading,
  language,
  timeZone,
  onOpenEntry,
  renderPurchaseAction,
}: {
  entry: Described;
  transfer?: TransferResponse;
  transaction?: TransactionResponse;
  heading: (label: string) => ReactNode;
  language: string;
  timeZone?: string;
  onOpenEntry?: (key: LedgerKey) => void;
  renderPurchaseAction?: LedgerEntryDetailProps['renderPurchaseAction'];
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
        {heading(t('kind.unreadable'))}
        <p className="text-sm text-muted-foreground">{t(`unreadable.${entry.reason}`)}</p>
        {formatDate(entry.date) ? <p className="text-sm">{formatDate(entry.date)}</p> : null}
      </div>
    );
  }

  const time = formatDate(entry.date);
  const enteredBy = entry.kind === 'purchaseForYou' ? entry.enteredBy : undefined;
  const hasDetails = Boolean(time) || Boolean(enteredBy) || entry.paidByCard === true;
  const ownPurchase = entry.kind === 'purchase' || entry.kind === 'purchaseForYou';

  return (
    <div className="grid min-w-0 gap-4">
      {heading(entryLabel(entry, t))}
      {transfer ? (
        <div className="grid min-w-0 gap-1">
          <div className={moneyColumns}>
            <AmountRow
              label={t('detail.amount')}
              testId="detail-amount"
              cents={entry.cents}
              locale={language}
              amountClassName={entryAmountTone(entry)}
            />
          </div>
          {entry.kind === 'topUp' ? <p className="text-sm text-muted-foreground">{t('detail.topUp')}</p> : null}
        </div>
      ) : null}
      {hasDetails ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {time ? (
            <Field label={entry.kind === 'fine' ? t('detail.finedOn') : t('detail.time')} subdued>
              <time dateTime={entry.date}>{time}</time>
            </Field>
          ) : null}
          {enteredBy ? <Field label={t('detail.enteredBy')} subdued>{enteredBy}</Field> : null}
          {entry.paidByCard ? <Field label={t('detail.payment')} subdued>{t('paidByCard')}</Field> : null}
        </dl>
      ) : null}
      {transaction ? (
        <div className="grid min-w-0 gap-1">
          <PurchaseLines transaction={transaction} locale={language} />
          {ownPurchase ? renderPurchaseAction?.({ transaction, time, pointOfSale: entry.pointOfSale, enteredBy }) : null}
        </div>
      ) : null}
      {transfer ? (
        <TransferFields
          entry={entry}
          transfer={transfer}
          formatDate={formatDate}
          onOpenEntry={onOpenEntry}
        />
      ) : null}
    </div>
  );
}

export function LedgerEntryDetail({
  entryKey,
  accountId,
  entry,
  onOpenEntry,
  renderPurchaseAction,
  titleAs: Title = 'h2',
  timeZone,
}: LedgerEntryDetailProps) {
  const t = useLedgerTranslation();
  const { i18n } = useTranslation();

  const transactionId = idOf(entryKey, 'transaction');
  const transferId = idOf(entryKey, 'transfer');
  const transactionQuery = useTransactionDetail(transactionId, accountId);
  const transferQuery = useTransferDetail(entry === undefined ? transferId : undefined, accountId);
  const query = transactionId !== undefined ? transactionQuery : transferQuery;

  const heading = (label: string) => (
    <Title className="min-w-0 pr-9 text-xl leading-tight font-semibold tracking-tight wrap-anywhere sm:text-2xl">{label}</Title>
  );
  const notFound = () => <div role="status">{heading(t('detail.notFound'))}</div>;

  if (transactionId === undefined && transferId === undefined) return notFound();
  const fromList = transactionId === undefined && entry !== undefined;
  if (!fromList && query.isPending) {
    return (
      <div role="status" className="grid gap-4">
        {heading(t('detail.loading'))}
        <Skeletons />
      </div>
    );
  }
  if (!fromList && query.isError) {
    return (
      <div className="grid gap-3">
        <div role="alert">{heading(t('detail.error'))}</div>
        <Button className="h-11" variant="outline" onClick={() => void query.refetch()}>
          {t('detail.retry')}
        </Button>
      </div>
    );
  }
  if (!fromList && query.data === 'notFound') return notFound();

  const common = { heading, language: i18n.language, timeZone, onOpenEntry };
  if (transactionId !== undefined) {
    const transaction = transactionQuery.data;
    if (!transaction || transaction === 'notFound') return notFound();
    const described = describeEntry({
      type: 'transaction',
      mutation: { ...transaction, value: transaction.totalPriceInclVat },
    }, accountId);
    return <Body entry={described} transaction={transaction} renderPurchaseAction={renderPurchaseAction} {...common} />;
  }
  const transfer = entry?.record ?? (transferQuery.data as TransferResponse);
  const described = entry ?? describeEntry({ type: 'transfer', mutation: transfer as TransferResponse }, accountId);
  return <Body entry={described} transfer={transfer as TransferResponse} {...common} />;
}
