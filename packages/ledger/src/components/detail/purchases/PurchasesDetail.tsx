import { Button } from '@sudosos/ui';
import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup } from '../kind-detail';
import { DetailFacts, type DetailFact } from '../parts';
import { PurchaseLines } from './PurchaseLines';

function PurchasesBody({ entry, transfer, transaction, language, onOpenEntry, action }: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  if (transaction) {
    return (
      <div className="grid min-w-0 gap-1">
        <PurchaseLines transaction={transaction} locale={language} />
        {action}
      </div>
    );
  }
  const facts: DetailFact[] = [];
  const transactionId = transfer?.terminalPayment?.transactionId;
  if (entry.kind === 'cardPayment' && transactionId != null) {
    const text = t('detail.paidFor', { id: transactionId });
    facts.push({
      label: t('detail.purchase'),
      value:
        onOpenEntry === undefined ? (
          text
        ) : (
          <Button variant="link" className="min-h-11" onClick={() => onOpenEntry(`transaction-${transactionId}`)}>
            {text}
          </Button>
        ),
    });
  }
  return <DetailFacts facts={facts} />;
}

export const purchasesDetail: KindDetailGroup = {
  facts: ({ entry }, t) => {
    const facts: DetailFact[] = [];
    if (entry.kind === 'purchaseForYou' && entry.enteredBy) facts.push({ label: t('detail.enteredBy'), value: entry.enteredBy });
    if (entry.paidByCard) facts.push({ label: t('detail.payment'), value: t('paidByCard') });
    return facts;
  },
  Body: PurchasesBody,
};
