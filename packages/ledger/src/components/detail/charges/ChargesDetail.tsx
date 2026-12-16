import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup } from '../kind-detail';
import { DetailFacts, nonEmpty, type DetailFact } from '../parts';

function ChargesBody({ entry, transfer }: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  if (!transfer) return null;
  const facts: DetailFact[] = [];
  const add = (label: string, value: string) => facts.push({ label, value });

  switch (entry.kind) {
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
    case 'fine': {
      if (entry.cents === 0) add(t('detail.status'), t('detail.fineZero'));
      add(t('detail.fineWhy'), t('detail.fineWhyText'));
      add(t('detail.fineAvoid'), t('detail.fineAvoidText'));
      add(t('detail.fineWaiver'), t('detail.fineWaiverText'));
      const details = nonEmpty(transfer.description);
      if (details) add(t('detail.fineDetails'), details);
      break;
    }
    case 'finesWaived':
      add(t('detail.status'), t('detail.finesWaived'));
      break;
    case 'writeOff':
      add(t('detail.status'), t('detail.writeOff'));
      break;
    case 'inactivityFee':
      add(t('detail.status'), t('detail.inactivityFee'));
      break;
    default:
      break;
  }
  return <DetailFacts facts={facts} />;
}

export const chargesDetail: KindDetailGroup = {
  dateLabel: (entry, t) => (entry.kind === 'fine' ? t('detail.finedOn') : undefined),
  Body: ChargesBody,
};
