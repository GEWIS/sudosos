import type { TransferResponse } from '@sudosos/api';
import { Button, Money, cn } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup, KindDetailProps, LedgerTranslate } from '../kind-detail';
import { nonEmpty, type DetailFact } from '../parts';

type SectionTone = 'lead' | 'tip' | 'note';

interface Section {
  label: string;
  value: ReactNode;
  tone: SectionTone;
}

const sectionTone: Record<SectionTone, { group: string; label: string; value: string }> = {
  lead: { group: '', label: 'text-xs text-muted-foreground', value: 'text-[15px] leading-relaxed' },
  tip: {
    group: 'rounded-lg bg-muted px-3.5 py-3',
    label: 'text-xs font-semibold text-foreground',
    value: 'text-[15px] leading-relaxed',
  },
  note: { group: '', label: 'text-xs text-muted-foreground', value: 'text-sm leading-relaxed text-muted-foreground' },
};

function Sections({ sections }: { sections: readonly Section[] }) {
  if (sections.length === 0) return null;
  return (
    <dl className="grid min-w-0 gap-4 border-t border-border pt-4">
      {sections.map(({ label, value, tone }) => (
        <div key={label} className={cn('grid min-w-0 gap-1', sectionTone[tone].group)}>
          <dt className={sectionTone[tone].label}>{label}</dt>
          <dd className={cn('min-w-0 wrap-anywhere whitespace-pre-wrap', sectionTone[tone].value)}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

type FineResponse = NonNullable<TransferResponse['waivedFines']>['fines'][number];

function finesTotalCents(fines: readonly FineResponse[]) {
  return fines.reduce((total, fine) => total + fine.amount.amount, 0);
}

function waiverNoteKey(entryCents: number, fines: readonly FineResponse[]) {
  if (fines.length === 0) return 'detail.finesWaived';
  return entryCents >= finesTotalCents(fines) ? 'detail.finesWaivedFull' : 'detail.finesWaivedPart';
}

function ChargesAmountNote({ entry, transfer, audience }: KindDetailProps) {
  const t = useLedgerTranslation();
  switch (entry.kind) {
    case 'fine':
      return entry.cents === 0 ? <Note>{t('detail.fineZero', { context: audience })}</Note> : null;
    case 'finesWaived':
      return <Note>{t(waiverNoteKey(entry.cents, transfer?.waivedFines?.fines ?? []), { context: audience })}</Note>;
    case 'invoice':
      return <Note>{t('detail.invoiceCredited', { context: audience })}</Note>;
    case 'invoiceCredit':
      return <Note>{t('detail.invoiceCreditTaken', { context: audience })}</Note>;
    default:
      return null;
  }
}

function WaivedFines({ fines, language, formatDate }: { fines: readonly FineResponse[] } & Pick<KindDetailProps, 'language' | 'formatDate'>) {
  const t = useLedgerTranslation();
  return (
    <ul className="grid gap-1">
      {fines.map((fine) => {
        const date = formatDate(fine.createdAt);
        return (
          <li key={fine.id} className="flex min-w-0 flex-wrap gap-x-1.5">
            <span>{date ? t('detail.waivedFineOn', { date }) : t('detail.waivedFine')}</span>
            <Money className="whitespace-nowrap" variant="delta" cents={-fine.amount.amount} locale={language} />
          </li>
        );
      })}
    </ul>
  );
}

function ReversedInvoice({ transfer, onOpenEntry }: { transfer: TransferResponse } & Pick<KindDetailProps, 'onOpenEntry'>) {
  const t = useLedgerTranslation();
  const reference = nonEmpty(transfer.creditInvoice?.reference);
  const invoiceTransferId = transfer.creditInvoice?.transfer?.id;
  if (!reference) return null;
  const text = t('detail.invoiceReverses', { reference });
  if (invoiceTransferId === undefined || onOpenEntry === undefined) return text;
  return (
    <Button
      variant="link"
      className="h-auto min-h-11 justify-start p-0 text-left text-[15px] whitespace-normal"
      onClick={() => onOpenEntry(`transfer-${invoiceTransferId}`)}
    >
      {text}
    </Button>
  );
}

function chargeSections(
  { entry, audience, transfer, language, formatDate, onOpenEntry }: KindDetailProps,
  t: LedgerTranslate,
): Section[] {
  if (!transfer) return [];
  switch (entry.kind) {
    case 'fine':
      if (audience === 'staff') return [];
      return [
        { label: t('detail.fineWhy'), value: t('detail.fineWhyText'), tone: 'lead' },
        { label: t('detail.fineAvoid'), value: t('detail.fineAvoidText'), tone: 'tip' },
        { label: t('detail.fineWaiver'), value: t('detail.fineWaiverText'), tone: 'note' },
      ];
    case 'finesWaived': {
      const fines = transfer.waivedFines?.fines ?? [];
      if (fines.length === 0) return [];
      return [
        {
          label: t('detail.waivedFinesFor'),
          value: <WaivedFines fines={fines} language={language} formatDate={formatDate} />,
          tone: 'lead',
        },
      ];
    }
    case 'inactivityFee':
      if (audience === 'staff') return [];
      return [
        { label: t('detail.inactivityWhy'), value: t('detail.inactivityWhyText'), tone: 'lead' },
        { label: t('detail.inactivityAvoid'), value: t('detail.inactivityAvoidText'), tone: 'tip' },
      ];
    case 'writeOff':
      return [{ label: t('detail.writeOffWhat'), value: t('detail.writeOffText'), tone: 'lead' }];
    case 'invoice': {
      const invoice = transfer.invoice;
      const sections: Section[] = [];
      const description = nonEmpty(invoice?.description);
      if (description) sections.push({ label: t('detail.description'), value: description, tone: 'lead' });
      if (invoice?.currentState?.state === 'DELETED') {
        const reference = nonEmpty(invoice.reference);
        sections.push({
          label: t('detail.status'),
          value: (
            <>
              <span className="font-semibold">{t('detail.reversed')}</span>
              {'\n'}
              {reference
                ? t('detail.invoiceReversedText', { reference, context: audience })
                : t('detail.invoiceReversedTextUnnamed', { context: audience })}
            </>
          ),
          tone: 'tip',
        });
      }
      return sections;
    }
    case 'invoiceCredit': {
      const sections: Section[] = [];
      const reverses = <ReversedInvoice transfer={transfer} onOpenEntry={onOpenEntry} />;
      if (nonEmpty(transfer.creditInvoice?.reference)) sections.push({ label: t('detail.invoice'), value: reverses, tone: 'lead' });
      const description = nonEmpty(transfer.creditInvoice?.description);
      if (description) sections.push({ label: t('detail.description'), value: description, tone: 'lead' });
      return sections;
    }
    default:
      return [];
  }
}

function ChargesBody(props: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  return <Sections sections={chargeSections(props, t)} />;
}

function chargeFacts({ entry, transfer }: KindDetailProps, t: LedgerTranslate): DetailFact[] {
  if (!transfer) return [];
  if (entry.kind === 'fine') {
    const details = nonEmpty(transfer.description);
    if (!details) return [];
    const value = (
      <span className="block" data-proof-mask="">
        {details}
      </span>
    );
    return [{ label: t('detail.fineDetails'), value }];
  }
  if (entry.kind === 'invoice') {
    const reference = nonEmpty(transfer.invoice?.reference);
    return reference ? [{ label: t('detail.reference'), value: reference }] : [];
  }
  return [];
}

function chargeDateLabel(entry: KindDetailProps['entry'], t: LedgerTranslate): string | undefined {
  switch (entry.kind) {
    case 'fine':
      return t('detail.finedOn');
    case 'finesWaived':
      return t('detail.waivedOn');
    case 'inactivityFee':
      return t('detail.chargedOn');
    case 'writeOff':
      return t('detail.writtenOffOn');
    default:
      return undefined;
  }
}

export const chargesDetail: KindDetailGroup = {
  dateLabel: chargeDateLabel,
  facts: chargeFacts,
  AmountNote: ChargesAmountNote,
  Body: ChargesBody,
};
