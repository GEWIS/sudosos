import {
  useTransactionDetail,
  useTransferDetail,
  type TransactionResponse,
  type TransferResponse,
} from '@sudosos/api';
import { Button, Skeleton } from '@sudosos/ui';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  describeEntry,
  isOwnEntry,
  type LedgerEntry,
  type LedgerKey,
  type LedgerKind,
  type UnreadableEntry,
} from '../../describe.pure';
import { useLedgerTranslation, type LedgerAudience } from '../../i18n';
import { entryAmountTone, entryLabel } from '../LedgerRow';
import { chargesDetail } from './charges/ChargesDetail';
import type { KindDetailGroup, KindDetailProps } from './kind-detail';
import { AmountRow, Field, moneyColumns } from './parts';
import { paymentsDetail } from './payments/PaymentsDetail';
import { purchasesDetail } from './purchases/PurchasesDetail';
import { transactionValueForAccount } from './purchases/receipt.pure';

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
  audience?: LedgerAudience;
  entry?: LedgerEntry;
  onOpenEntry?: (key: LedgerKey) => void;
  renderPurchaseAction?: (receipt: PurchaseReceipt) => ReactNode;
  titleAs?: ComponentType<{ children: ReactNode; className: string }> | 'h2';
  timeZone?: string;
}

const detailGroups = {
  purchase: purchasesDetail,
  purchaseForYou: purchasesDetail,
  cardPayment: purchasesDetail,
  sale: purchasesDetail,
  topUp: paymentsDetail,
  paymentRequest: paymentsDetail,
  transferIn: paymentsDetail,
  transferOut: paymentsDetail,
  manualCredit: paymentsDetail,
  manualDebit: paymentsDetail,
  payout: paymentsDetail,
  sellerPayout: paymentsDetail,
  fine: chargesDetail,
  finesWaived: chargesDetail,
  inactivityFee: chargesDetail,
  writeOff: chargesDetail,
  invoice: chargesDetail,
  invoiceCredit: chargesDetail,
} satisfies Record<LedgerKind, KindDetailGroup>;

function idOf(key: LedgerKey, prefix: 'transaction' | 'transfer'): number | undefined {
  if (!key.startsWith(`${prefix}-`)) return undefined;
  const id = Number(key.slice(prefix.length + 1));
  return Number.isInteger(id) ? id : undefined;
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

function Body({
  entry,
  accountId,
  audience,
  transfer,
  transaction,
  heading,
  language,
  timeZone,
  onOpenEntry,
  renderPurchaseAction,
}: {
  entry: Described;
  accountId: number;
  audience: LedgerAudience;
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

  const group: KindDetailGroup = detailGroups[entry.kind];
  const props: KindDetailProps = { entry, accountId, audience, transfer, transaction, language, formatDate, onOpenEntry };
  const time = formatDate(entry.date);
  const facts = group.facts?.(props, t) ?? [];
  const ownPurchase = entry.kind === 'purchase' || entry.kind === 'purchaseForYou';
  const enteredBy = entry.kind === 'purchaseForYou' ? entry.enteredBy : undefined;
  const action =
    transaction && ownPurchase
      ? renderPurchaseAction?.({ transaction, time, pointOfSale: entry.pointOfSale, enteredBy })
      : undefined;
  const { AmountNote, Body: KindBody } = group;

  return (
    <div className="grid min-w-0 gap-4">
      {heading(entryLabel(entry, t, audience))}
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
          {AmountNote ? <AmountNote {...props} /> : null}
        </div>
      ) : null}
      {time || facts.length > 0 ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {time ? (
            <Field label={group.dateLabel?.(entry, t) ?? t('detail.time')} subdued>
              <time dateTime={entry.date}>{time}</time>
            </Field>
          ) : null}
          {facts.map(({ label, value }) => (
            <Field key={label} label={label} subdued>
              {value}
            </Field>
          ))}
        </dl>
      ) : null}
      <KindBody {...props} action={action} />
    </div>
  );
}

export function LedgerEntryDetail({
  entryKey,
  accountId,
  audience = 'member',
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
    <Title className="min-w-0 pr-10 text-xl leading-tight font-semibold tracking-tight wrap-anywhere sm:text-2xl">{label}</Title>
  );
  const notFound = () => <div role="status">{heading(t('detail.notFound', { context: audience }))}</div>;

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

  const common = { accountId, audience, heading, language: i18n.language, timeZone, onOpenEntry };
  if (transactionId !== undefined) {
    const transaction = transactionQuery.data;
    if (!transaction || transaction === 'notFound') return notFound();
    if (!isOwnEntry(transaction, accountId)) return notFound();
    const described = describeEntry({
      type: 'transaction',
      mutation: { ...transaction, value: transactionValueForAccount(transaction, accountId) },
    }, accountId);
    return <Body entry={described} transaction={transaction} renderPurchaseAction={renderPurchaseAction} {...common} />;
  }
  const transfer = entry?.record ?? (transferQuery.data as TransferResponse);
  const described = entry ?? describeEntry({ type: 'transfer', mutation: transfer as TransferResponse }, accountId);
  return <Body entry={described} transfer={transfer as TransferResponse} {...common} />;
}
