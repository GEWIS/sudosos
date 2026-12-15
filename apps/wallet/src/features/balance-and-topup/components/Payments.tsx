import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type FinancialMutationResponse, useDepositReceipt, useProcessingDeposits } from '@sudosos/api';
import { Alert, Button, Money } from '@sudosos/ui';
import { activityRow, supported } from '../hooks/wallet.pure';

export function Receipt({
  id,
  depositId,
  records,
  children,
}: {
  records: FinancialMutationResponse[];
  id: number;
  depositId: number;
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { receipt, status, expired, unavailable, refetch, checking } = useDepositReceipt(id, depositId);
  const [separate, setSeparate] = useState(false);
  const uncertain = expired || unavailable;
  const pending = uncertain || status === 'PENDING' || status === 'PROCESSING';
  const visibleCredit =
    !uncertain &&
    status === 'POSTED' &&
    receipt?.transferId &&
    records.some((record) => {
      const row = activityRow(record, id);
      return row?.label === 'deposit' && row.transfer === receipt.transferId && row.cents === receipt.amount.amount;
    });
  return (
    <>
      <Alert
        className={visibleCredit ? 'sr-only' : undefined}
        variant={uncertain ? 'warning' : status === 'POSTED' ? 'success' : 'info'}
      >
        {uncertain ? t('support') : t(status)}{' '}
        {receipt && supported(receipt.amount) ? <Money cents={receipt.amount.amount} locale={i18n.language} /> : null}
        {uncertain ? (
          <Button className="mt-3 w-full" disabled={checking} onClick={() => refetch()}>
            {t(checking ? 'checking' : 'check')}
          </Button>
        ) : null}
      </Alert>
      {pending && !separate
        ? children && (
            <Button variant="ghost" onClick={() => setSeparate(true)}>
              {t('separate')}
            </Button>
          )
        : children}
    </>
  );
}

export function Processing({ id, depositId }: { id: number; depositId?: number }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const list = useProcessingDeposits(id);
  if (list.isError)
    return (
      <Alert variant="destructive" title={t('pending')}>
        <Button variant="outline" onClick={() => list.refetch()}>
          {t('retryPending')}
        </Button>
      </Alert>
    );
  return list.data
    ?.filter((item) => item.id !== depositId && supported(item.amount))
    .map((item) => (
      <Alert key={item.id}>
        <a className="underline" href={`/?depositId=${item.id}`}>
          {t('PROCESSING')} <Money cents={item.amount.amount} locale={i18n.language} />
        </a>
      </Alert>
    ));
}
