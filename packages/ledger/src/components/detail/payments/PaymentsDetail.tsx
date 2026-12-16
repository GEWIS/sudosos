import type { BaseUserResponse, TransferResponse } from '@sudosos/api';
import { cn } from '@sudosos/ui';
import type { LedgerEntry } from '../../../describe.pure';
import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup, KindDetailProps, LedgerTranslate } from '../kind-detail';
import { Field, nonEmpty, type DetailFact } from '../parts';
import { writtenDescription } from './server-text.pure';

interface RouteStop {
  name: string;
  note?: string;
}

interface WrittenText {
  label: string;
  text: string;
}

interface PaymentStory {
  from: RouteStop;
  to: RouteStop;
  written?: WrittenText;
  facts: DetailFact[];
}

function fullName(user: BaseUserResponse | undefined): string | undefined {
  return nonEmpty(`${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim());
}

function requester(transfer: TransferResponse, t: LedgerTranslate): string | undefined {
  const request = transfer.paymentRequest;
  if (request?.createdBy == null) return undefined;
  if (request.createdBy.id === request.for?.id) return t('detail.payments.requestedByYou');
  const name = fullName(request.createdBy);
  return name ? t('detail.payments.requestedBy', { name }) : undefined;
}

function paymentStory(
  { entry, transfer, formatDate }: KindDetailProps & { transfer: TransferResponse },
  t: LedgerTranslate,
): PaymentStory | undefined {
  const balance: RouteStop = { name: t('detail.payments.yourBalance') };
  const correction: RouteStop = { name: t('detail.payments.correction'), note: t('detail.payments.correctionBy') };
  const other: RouteStop = { name: entry.counterparty ?? t('detail.payments.otherAccount') };
  const description = writtenDescription(transfer.description);

  switch (entry.kind) {
    case 'topUp':
      return {
        from: { name: t('detail.payments.onlinePayment'), note: t('detail.payments.onlinePaymentNote') },
        to: balance,
        facts: [],
      };
    case 'paymentRequest': {
      const request = nonEmpty(transfer.paymentRequest?.description);
      return {
        from: { name: t('detail.payments.paymentRequest'), note: requester(transfer, t) },
        to: balance,
        written: request ? { label: t('detail.payments.request'), text: request } : undefined,
        facts: [],
      };
    }
    case 'transferIn':
    case 'transferOut':
      return {
        from: entry.kind === 'transferIn' ? other : balance,
        to: entry.kind === 'transferIn' ? balance : other,
        written: description ? { label: t('detail.description'), text: description } : undefined,
        facts: [],
      };
    case 'manualCredit':
    case 'manualDebit':
      return {
        from: entry.kind === 'manualCredit' ? correction : balance,
        to: entry.kind === 'manualCredit' ? balance : correction,
        written: description ? { label: t('detail.payments.reason'), text: description } : undefined,
        facts: [],
      };
    case 'payout':
      return { from: balance, to: { name: t('detail.payments.bankAccount') }, facts: [] };
    case 'sellerPayout': {
      const payout = transfer.sellerPayout;
      const facts: DetailFact[] = [];
      const reference = nonEmpty(payout?.reference);
      if (reference) facts.push({ label: t('detail.reference'), value: reference });
      const from = formatDate(payout?.startDate);
      const till = formatDate(payout?.endDate);
      if (from && till) facts.push({ label: t('detail.payments.period'), value: t('detail.payments.periodRange', { from, till }) });
      const seller = fullName(transfer.from);
      return {
        from: seller ? { name: seller, note: t('detail.payments.salesBalance') } : { name: t('detail.payments.salesBalance') },
        to: { name: t('detail.payments.outsideSudosos'), note: t('detail.payments.sellerNote') },
        facts,
      };
    }
    default:
      return undefined;
  }
}

const dot = "before:absolute before:top-[0.1875rem] before:left-1 before:size-2.5 before:rounded-full before:border-2 before:border-muted-foreground before:content-['']";
const connector =
  "after:absolute after:top-[1.0625rem] after:bottom-[-0.6875rem] after:left-[calc(0.5625rem-0.5px)] after:w-px after:bg-muted-foreground/50 after:content-['']";

function Stop({ label, stop, leading }: { label: string; stop: RouteStop; leading: boolean }) {
  return (
    <div className={cn('relative grid min-w-0 gap-0.5 pl-7', dot, leading ? cn('before:bg-card', connector) : 'before:bg-muted-foreground')}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-[15px] font-medium wrap-anywhere">{stop.name}</dd>
      {stop.note ? <dd className="text-sm text-muted-foreground wrap-anywhere">{stop.note}</dd> : null}
    </div>
  );
}

function PaymentsBody(props: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  const { transfer } = props;
  const story = transfer ? paymentStory({ ...props, transfer }, t) : undefined;
  if (!story) return null;
  const { from, to, written, facts } = story;

  return (
    <div className="grid min-w-0 gap-5 border-t border-border pt-4">
      <dl className="grid min-w-0 gap-3" data-testid="payment-route">
        <Stop label={t('detail.payments.from')} stop={from} leading />
        <Stop label={t('detail.payments.to')} stop={to} leading={false} />
      </dl>
      {written ? (
        <dl className="grid min-w-0 gap-1">
          <dt className="text-xs text-muted-foreground">{written.label}</dt>
          <dd className="border-l-2 border-border pl-3 text-[15px] wrap-anywhere whitespace-pre-wrap">{written.text}</dd>
        </dl>
      ) : null}
      {facts.length > 0 ? (
        <dl className="grid min-w-0 gap-3">
          {facts.map(({ label, value }) => (
            <Field key={label} label={label}>
              {value}
            </Field>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

const dateLabels: Partial<Record<LedgerEntry['kind'], Parameters<LedgerTranslate>[0]>> = {
  topUp: 'detail.payments.addedOn',
  paymentRequest: 'detail.payments.paidOn',
  transferIn: 'detail.payments.receivedOn',
  transferOut: 'detail.payments.sentOn',
  manualCredit: 'detail.payments.correctedOn',
  manualDebit: 'detail.payments.correctedOn',
  payout: 'detail.payments.paidOutOn',
  sellerPayout: 'detail.payments.paidOutOn',
};

export const paymentsDetail: KindDetailGroup = {
  dateLabel: (entry, t) => {
    const key = dateLabels[entry.kind];
    return key ? t(key) : undefined;
  },
  facts: ({ entry, transfer, formatDate }, t) => {
    const requested = entry.kind === 'payout' ? formatDate(transfer?.payoutRequest?.createdAt) : undefined;
    return requested ? [{ label: t('detail.payments.requestedOn'), value: requested }] : [];
  },
  Body: PaymentsBody,
};
