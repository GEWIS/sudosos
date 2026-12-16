import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type FinancialMutationResponse, useDepositReceipt, useProcessingDeposits } from '@sudosos/api';
import { describePage } from '@sudosos/ledger';
import { Button, Money } from '@sudosos/ui';
import type { TopupVerification } from './Checkout';
import { BalanceRecovery } from './BalanceRecovery';
import { supported } from '../hooks/wallet.pure';

export function Receipt({
  id,
  depositId,
  records,
  checkout,
  renderCard,
  balanceUpdatedAt,
  lastTransferId,
}: {
  records: FinancialMutationResponse[];
  id: number;
  depositId: number;
  balanceUpdatedAt: number;
  lastTransferId?: number;
  checkout?: (verification?: TopupVerification) => React.ReactNode;
  renderCard: (controls: React.ReactNode, pendingCents?: number, note?: React.ReactNode) => React.ReactNode;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { receipt, receiptUpdatedAt, status, expired, unavailable, refetch, checking } = useDepositReceipt(id, depositId);
  const [separate, setSeparate] = useState(false);
  const uncertain = expired || unavailable;
  const pending = uncertain || status === 'PENDING' || status === 'PROCESSING';
  // A posted receipt can arrive one render before the refreshed balance includes its transfer.
  const awaitingBalance = status === 'POSTED' && receipt?.transferId != null && lastTransferId != null
    && lastTransferId < receipt.transferId && balanceUpdatedAt < receiptUpdatedAt;
  if (!uncertain && !separate && checkout && (pending || awaitingBalance)) {
    const amount = receipt && supported(receipt.amount) ? receipt.amount.amount : undefined;
    return renderCard(checkout({
      status: status === 'PROCESSING' ? 'PROCESSING' : 'PENDING',
      amount,
      startSeparate: () => setSeparate(true),
    }), amount);
  }
  const visibleCredit =
    !uncertain &&
    status === 'POSTED' &&
    receipt?.transferId &&
    describePage(records, id).some(
      (entry) =>
        entry.kind === 'topUp' && entry.key === `transfer-${receipt.transferId}` && entry.cents === receipt.amount.amount,
    );
  const amount = receipt && supported(receipt.amount) ? <Money cents={receipt.amount.amount} locale={i18n.language} /> : null;
  if (uncertain && !separate) {
    return renderCard(
      <BalanceRecovery
        title={t('unconfirmed')}
        detail={t('support')}
        amount={amount}
        busy={checking}
        action={t(checking ? 'checking' : 'check')}
        onCheck={() => refetch()}
        onSeparate={checkout ? () => setSeparate(true) : undefined}
      />,
    );
  }
  return renderCard(checkout?.(), undefined,
    <span role="status" className={visibleCredit ? 'sr-only' : undefined}>
      {uncertain ? t('unconfirmed') : t(status)} {amount}
      {uncertain && (
        <button type="button" className="ms-2 underline" disabled={checking} onClick={() => refetch()}>
          {t(checking ? 'checking' : 'check')}
        </button>
      )}
    </span>,
  );
}

export function Processing({ id, depositId }: { id: number; depositId?: number }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const list = useProcessingDeposits(id);
  if (list.isError)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
        {t('pending')}
        <Button variant="link" onClick={() => list.refetch()}>
          {t('retryPending')}
        </Button>
      </div>
    );
  const others = list.data?.filter((item) => item.id !== depositId && supported(item.amount));
  if (!others?.length) return null;
  return (
    <ul aria-label={t('PROCESSING')} className="grid gap-2 text-sm text-muted-foreground">
      {others.map((item) => (
        <li key={item.id}>
          <span role="status">
            <a className="underline" href={`/?depositId=${item.id}`}>
              {t('PROCESSING')} <Money cents={item.amount.amount} locale={i18n.language} />
            </a>
          </span>
        </li>
      ))}
    </ul>
  );
}
