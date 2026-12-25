import type { BaseUserResponse, TransferResponse } from '@sudosos/api';
import type { LedgerEntry } from '../../../describe.pure';
import { useLedgerTranslation, type LedgerAudience } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup, KindDetailProps, LedgerTranslate } from '../kind-detail';
import { Field, nonEmpty, type DetailFact } from '../parts';
import { writtenDescription } from './server-text.pure';

interface Party {
  name: string;
  note?: string;
}

interface Side {
  direction: 'from' | 'to';
  party: Party;
}

interface WrittenText {
  label: string;
  text: string;
}

interface PaymentStory {
  sides: Side[];
  written?: WrittenText;
  facts: DetailFact[];
}

function fullName(user: BaseUserResponse | undefined): string | undefined {
  return nonEmpty(`${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim());
}

function requester(transfer: TransferResponse, audience: LedgerAudience, t: LedgerTranslate): string | undefined {
  const request = transfer.paymentRequest;
  if (request?.createdBy == null) return undefined;
  if (audience === 'member' && request.createdBy.id === request.for?.id) return t('detail.payments.requestedByYou');
  const name = fullName(request.createdBy);
  return name ? t('detail.payments.requestedBy', { name }) : undefined;
}

function paymentStory(
  { entry, audience, transfer, formatDate }: KindDetailProps & { transfer: TransferResponse },
  t: LedgerTranslate,
): PaymentStory | undefined {
  const correction: Party = { name: t('detail.payments.correction'), note: t('detail.payments.correctionBy') };
  const other: Party = { name: entry.counterparty ?? t('detail.payments.otherAccount') };
  const description = writtenDescription(transfer.description);

  switch (entry.kind) {
    case 'topUp':
      return {
        sides: [
          {
            direction: 'from',
            party: { name: t('detail.payments.onlinePayment'), note: t('detail.payments.onlinePaymentNote', { context: audience }) },
          },
        ],
        facts: [],
      };
    case 'paymentRequest': {
      const request = nonEmpty(transfer.paymentRequest?.description);
      return {
        sides: [{ direction: 'from', party: { name: t('detail.payments.paymentRequest'), note: requester(transfer, audience, t) } }],
        written: request ? { label: t('detail.payments.request'), text: request } : undefined,
        facts: [],
      };
    }
    case 'transferIn':
    case 'transferOut':
      return {
        sides: [{ direction: entry.kind === 'transferIn' ? 'from' : 'to', party: other }],
        written: description ? { label: t('detail.description'), text: description } : undefined,
        facts: [],
      };
    case 'manualCredit':
    case 'manualDebit':
      return {
        sides: [{ direction: entry.kind === 'manualCredit' ? 'from' : 'to', party: correction }],
        written: description ? { label: t('detail.payments.reason'), text: description } : undefined,
        facts: [],
      };
    case 'payout':
      return { sides: [{ direction: 'to', party: { name: t('detail.payments.bankAccount', { context: audience }) } }], facts: [] };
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
        sides: [
          { direction: 'from', party: seller ? { name: seller, note: t('detail.payments.salesBalance') } : { name: t('detail.payments.salesBalance') } },
          { direction: 'to', party: { name: t('detail.payments.outsideSudosos'), note: t('detail.payments.sellerNote') } },
        ],
        facts,
      };
    }
    default:
      return undefined;
  }
}

function PartyField({ direction, party }: Side) {
  const t = useLedgerTranslation();
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs text-muted-foreground">{t(direction === 'from' ? 'detail.payments.from' : 'detail.payments.to')}</dt>
      <dd className="text-[15px] font-medium wrap-anywhere">{party.name}</dd>
      {party.note ? <dd className="text-sm text-muted-foreground wrap-anywhere">{party.note}</dd> : null}
    </div>
  );
}

function PaymentsBody(props: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  const { transfer } = props;
  const story = transfer ? paymentStory({ ...props, transfer }, t) : undefined;
  if (!story) return null;
  const { sides, written, facts } = story;

  return (
    <div className="grid min-w-0 gap-5 border-t border-border pt-4">
      <dl className="grid min-w-0 gap-3" data-testid="payment-parties">
        {sides.map((side) => (
          <PartyField key={side.direction} {...side} />
        ))}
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
