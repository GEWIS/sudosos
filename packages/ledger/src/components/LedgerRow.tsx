import type { TransferResponse } from '@sudosos/api';
import { cn, Money } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { LedgerEntry, LedgerKey, UnreadableEntry } from '../describe.pure';
import { useLedgerTranslation } from '../i18n';

type Described = LedgerEntry | UnreadableEntry;
type Translate = ReturnType<typeof useLedgerTranslation>;

// Shared by the row hitbox and the day headings it lines up with.
export const ledgerRowInset = 'px-3';

function nonEmpty(value: string | undefined | null): string | undefined {
  return value == null || value.trim() === '' ? undefined : value;
}

/** Interpolated labels fall back to the plain label when the value is missing. Never reads a transfer's own `description`. */
export function entryLabel(entry: LedgerEntry, t: Translate): string {
  const transfer = entry.record as TransferResponse;
  switch (entry.kind) {
    case 'purchase':
    case 'purchaseForYou':
      return entry.pointOfSale
        ? t('kind.purchaseAt', { pointOfSale: entry.pointOfSale })
        : t('kind.purchase');
    case 'sale':
      return entry.pointOfSale ? t('kind.saleAt', { pointOfSale: entry.pointOfSale }) : t('kind.sale');
    case 'paymentRequest': {
      const description = nonEmpty(transfer.paymentRequest?.description);
      return description ? t('kind.paymentRequestNamed', { description }) : t('kind.paymentRequest');
    }
    case 'invoice': {
      const reference = nonEmpty(transfer.invoice?.reference);
      return reference ? t('kind.invoiceNamed', { reference }) : t('kind.invoice');
    }
    case 'invoiceCredit': {
      const reference = nonEmpty(transfer.creditInvoice?.reference);
      return reference ? t('kind.invoiceCreditNamed', { reference }) : t('kind.invoiceCredit');
    }
    case 'sellerPayout': {
      const reference = nonEmpty(transfer.sellerPayout?.reference);
      return reference ? t('kind.sellerPayoutNamed', { reference }) : t('kind.sellerPayout');
    }
    case 'transferIn':
      return entry.counterparty ? t('kind.transferInFrom', { name: entry.counterparty }) : t('kind.transferIn');
    case 'transferOut':
      return entry.counterparty ? t('kind.transferOutTo', { name: entry.counterparty }) : t('kind.transferOut');
    case 'manualCredit':
    case 'manualDebit':
      return t('kind.correction');
    default:
      return t(`kind.${entry.kind}`);
  }
}

export function entryAmountTone(entry: LedgerEntry) {
  return entry.kind === 'topUp' && entry.cents > 0 ? 'text-success' : 'text-foreground';
}

function transferId(key: string): string | undefined {
  return key.startsWith('transfer-') ? key.slice('transfer-'.length) : undefined;
}

export interface LedgerRowProps {
  entry: Described;
  onOpen?: (key: LedgerKey) => void;
  /** Show the date next to the time, for lists without day headings. */
  showDate?: boolean;
  /** Time zone for the displayed time. Defaults to the runtime's zone. */
  timeZone?: string;
}

export function LedgerRow({ entry, onOpen, showDate = false, timeZone }: LedgerRowProps) {
  const t = useLedgerTranslation();
  const { i18n } = useTranslation();
  const language = i18n.language;

  const date = entry.date === undefined ? undefined : new Date(entry.date);
  const time =
    date === undefined || Number.isNaN(date.getTime())
      ? undefined
      : date.toLocaleString(language, showDate ? { dateStyle: 'medium', timeStyle: 'short', timeZone } : { timeStyle: 'short', timeZone });

  const unreadable = entry.kind === 'unreadable';
  const label = unreadable ? t('kind.unreadable') : entryLabel(entry, t);
  const opens = onOpen !== undefined && !unreadable && entry.kind !== 'sale';
  const notes: string[] = [];
  if (unreadable) notes.push(t(`unreadable.${entry.reason}`));
  else {
    if (entry.kind === 'purchaseForYou' && entry.enteredBy) notes.push(t('enteredBy', { name: entry.enteredBy }));
    if (entry.paidByCard) notes.push(t('paidByCard'));
  }

  const content = (
    <>
      <div className={cn('min-w-0 text-left wrap-anywhere select-text', unreadable && 'col-span-full')}>
        <span className={cn('block font-medium leading-snug', opens && 'truncate')} title={opens ? label : undefined}>
          {label}
        </span>
        {time !== undefined || notes.length > 0 ? (
          <span
            className={cn('mt-0.5 block text-xs leading-snug text-muted-foreground', opens && 'truncate')}
            title={opens ? [time, ...notes].filter(Boolean).join(' · ') : undefined}
          >
            {time !== undefined ? (
              <time dateTime={entry.date}>{time}</time>
            ) : null}
            {notes.map((note, index) => (
              <span key={note}>
                {time !== undefined || index > 0 ? <span aria-hidden="true"> · </span> : null}
                <span>{note}</span>
              </span>
            ))}
          </span>
        ) : null}
      </div>
      {unreadable ? null : (
        <Money
          data-testid="ledger-row-amount"
          className={cn('font-semibold', entryAmountTone(entry))}
          variant="delta"
          cents={entry.cents}
          locale={language}
          alignCurrency
        />
      )}
    </>
  );

  const rowClass = cn(
    'col-span-full grid min-h-16 w-full grid-cols-[minmax(0,1fr)_max-content] items-center gap-x-3 py-1 text-[0.9375rem] [[data-ledger-list]_&]:grid-cols-subgrid',
    ledgerRowInset,
  );

  return (
    <li
      data-transfer={transferId(entry.key)}
      className="col-span-full grid [[data-ledger-list]_&]:grid-cols-subgrid [[data-ledger-list]_&]:last:border-b [[data-ledger-list]_&]:last:border-transparent"
    >
      {opens ? (
        <button
          type="button"
          data-entry-key={entry.key}
          aria-haspopup="dialog"
          className={cn(rowClass, 'h-16 cursor-pointer rounded-md transition-colors hover:bg-muted/50 active:bg-muted focus-visible:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none')}
          onClick={() => onOpen(entry.key)}
        >
          {content}
        </button>
      ) : (
        <div className={rowClass}>{content}</div>
      )}
    </li>
  );
}
