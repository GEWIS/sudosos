import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps, KindDetailGroup } from '../kind-detail';
import type { DetailFact } from '../parts';
import { CardPaymentBody } from './CardPaymentDetail';
import { PurchaseLines } from './PurchaseLines';

function ReceiptBody({ entry, accountId, audience, transaction, language, action }: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  if (!transaction) return null;
  const sellerId = entry.kind === 'sale' ? accountId : undefined;
  return (
    <div className="grid min-w-0 gap-4 border-t border-border pt-4">
      {entry.kind === 'purchaseForYou' && audience === 'member' ? (
        <p data-testid="entered-for-you" className="rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          {t('detail.enteredForYou')}
        </p>
      ) : null}
      <PurchaseLines transaction={transaction} locale={language} sellerId={sellerId} />
      {entry.paidByCard ? (
        <p data-testid="paid-by-card" className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{t('detail.paidByCardAtTill')}</span>{' '}
          {t('detail.paidByCardBalance', { context: audience })}
        </p>
      ) : null}
      {action ? <div className="-mt-3 grid min-w-0">{action}</div> : null}
    </div>
  );
}

function PurchasesBody(props: KindDetailBodyProps) {
  return props.entry.kind === 'cardPayment' ? <CardPaymentBody {...props} /> : <ReceiptBody {...props} />;
}

export const purchasesDetail: KindDetailGroup = {
  facts: ({ entry }, t) => {
    const facts: DetailFact[] = [];
    if (entry.kind === 'purchaseForYou' && entry.enteredBy) facts.push({ label: t('detail.enteredBy'), value: entry.enteredBy });
    return facts;
  },
  Body: PurchasesBody,
};
