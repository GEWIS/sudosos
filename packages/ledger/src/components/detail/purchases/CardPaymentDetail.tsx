import { useTransactionDetail, type TransactionResponse } from '@sudosos/api';
import { Skeleton, cn } from '@sudosos/ui';
import type { ReactNode } from 'react';
import type { LedgerKey } from '../../../describe.pure';
import { useLedgerTranslation } from '../../../i18n';
import type { KindDetailBodyProps } from '../kind-detail';
import { Field, nonEmpty } from '../parts';
import { receiptLines } from './PurchaseLines';

const purchaseCard = 'grid w-full min-w-0 gap-0.5 rounded-lg border border-border px-3 py-2.5 text-left';

function Chevron() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-muted-foreground">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PurchaseCard({
  title,
  summary,
  target,
  onOpenEntry,
}: {
  title: string;
  summary?: string;
  target: LedgerKey;
  onOpenEntry?: (key: LedgerKey) => void;
}) {
  const content = (
    <>
      <span className="flex min-w-0 items-center justify-between gap-3 text-[15px] font-medium">
        <span className="min-w-0 wrap-anywhere">{title}</span>
        {onOpenEntry ? <Chevron /> : null}
      </span>
      {summary ? <span className="line-clamp-2 text-sm text-muted-foreground wrap-anywhere">{summary}</span> : null}
    </>
  );
  if (onOpenEntry === undefined) return <div className={purchaseCard}>{content}</div>;
  return (
    <button
      type="button"
      data-testid="paid-purchase"
      className={cn(
        purchaseCard,
        'min-h-11 cursor-pointer transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      )}
      onClick={() => onOpenEntry(target)}
    >
      {content}
    </button>
  );
}

function PurchaseCardSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className={purchaseCard}>
      <Skeleton className="my-0.5 h-[1lh] w-1/2 text-[15px]" />
      <Skeleton className="h-[1lh] w-3/4 text-sm" />
    </div>
  );
}

function productSummary(transaction: TransactionResponse) {
  return receiptLines(transaction)
    .map((line) => (line.amount > 1 ? `${line.amount}× ${line.product.name}` : line.product.name))
    .join(', ');
}

function PaidPurchase({
  transactionId,
  accountId,
  onOpenEntry,
}: {
  transactionId: number;
  accountId: number;
  onOpenEntry?: (key: LedgerKey) => void;
}) {
  const t = useLedgerTranslation();
  const query = useTransactionDetail(transactionId, accountId);
  const target: LedgerKey = `transaction-${transactionId}`;

  if (query.isPending) return <PurchaseCardSkeleton label={t('detail.loadingPurchase')} />;
  if (query.data === 'notFound') return <p className="text-[15px]">{t('detail.purchaseGone')}</p>;
  if (query.data === undefined) {
    return <PurchaseCard title={t('detail.purchaseNumber', { id: transactionId })} target={target} onOpenEntry={onOpenEntry} />;
  }
  const pointOfSale = nonEmpty(query.data.pointOfSale?.name);
  return (
    <PurchaseCard
      title={pointOfSale ? t('kind.purchaseAt', { pointOfSale: pointOfSale.trim() }) : t('kind.purchase')}
      summary={productSummary(query.data)}
      target={target}
      onOpenEntry={onOpenEntry}
    />
  );
}

export function CardPaymentBody({ audience, transfer, onOpenEntry }: KindDetailBodyProps) {
  const t = useLedgerTranslation();
  const transactionId = transfer?.terminalPayment?.transactionId ?? undefined;
  const buyerId = transfer?.to?.id;

  let paidFor: ReactNode;
  if (transactionId === undefined || buyerId === undefined) paidFor = <p className="text-[15px]">{t('detail.unlinkedPurchase')}</p>;
  else paidFor = <PaidPurchase transactionId={transactionId} accountId={buyerId} onOpenEntry={onOpenEntry} />;

  return (
    <div className="grid min-w-0 gap-4 border-t border-border pt-4">
      <dl className="grid min-w-0">
        <Field label={t('detail.paidFor')}>{paidFor}</Field>
      </dl>
      <p className="text-sm text-muted-foreground">
        {t(transactionId === undefined ? 'detail.cardPaymentUnlinked' : 'detail.cardPaymentExplained', { context: audience })}
      </p>
    </div>
  );
}
