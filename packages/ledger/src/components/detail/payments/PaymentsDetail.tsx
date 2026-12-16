import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup, KindDetailProps } from '../kind-detail';
import { DetailFacts, nonEmpty, type DetailFact } from '../parts';

const historicalAuditNote = /^PaymentRequest [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12} fulfilled externally by \d+: /i;

function TopUpNote({ entry }: KindDetailProps) {
  const t = useLedgerTranslation();
  return entry.kind === 'topUp' ? <p className="text-sm text-muted-foreground">{t('detail.topUp')}</p> : null;
}

function PaymentsBody({ entry, transfer, formatDate }: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  if (!transfer) return null;
  const facts: DetailFact[] = [];
  const add = (label: string, value: string) => facts.push({ label, value });

  switch (entry.kind) {
    case 'paymentRequest': {
      const description = nonEmpty(transfer.paymentRequest?.description);
      if (description) add(t('detail.request'), description);
      add(t('detail.status'), t('detail.requestPaid'));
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
    case 'transferIn':
    case 'transferOut':
    case 'manualCredit':
    case 'manualDebit': {
      if (entry.counterparty) add(entry.kind === 'transferIn' ? t('detail.from') : t('detail.to'), entry.counterparty);
      const description = nonEmpty(transfer.description);
      const historicalAudit = entry.kind === 'manualCredit' && historicalAuditNote.test(description ?? '');
      if (description && !historicalAudit) add(t('detail.description'), description);
      break;
    }
    default:
      break;
  }
  return <DetailFacts facts={facts} />;
}

export const paymentsDetail: KindDetailGroup = {
  AmountNote: TopUpNote,
  Body: PaymentsBody,
};
