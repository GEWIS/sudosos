import type { TransactionResponse } from '@sudosos/api';
import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { transactionMutationReason } from '../hooks/correction.pure';
import { formatEurosFromCents, userFullName } from '../../../lib/format.pure';
import { SellerPayoutWarnings, type SellerPayoutWarningGroup } from './SellerPayoutWarnings';

export interface DeleteTransactionDialogProps {
  transaction: TransactionResponse;
  sellerPayoutWarnings: readonly SellerPayoutWarningGroup[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteTransactionDialog({
  transaction,
  sellerPayoutWarnings,
  onClose,
  onConfirm,
}: DeleteTransactionDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const [deleting, setDeleting] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  async function handleDelete(): Promise<void> {
    setDeleting(true);
    setErrorKey(null);
    try {
      await onConfirm();
    } catch (error) {
      setErrorKey(transactionMutationReason(error));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !deleting) onClose();
      }}
      open
    >
      <DialogContent closeLabel={t('actions.close')}>
        <DialogHeader>
          <DialogTitle>
            <span data-proof-mask="fixed">
              {t('deleteTransaction.title', { id: transaction.id })}
            </span>
          </DialogTitle>
          <DialogDescription>{t('deleteTransaction.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 text-sm">
          <p>
            {t('deleteTransaction.buyerRefund', {
              name: userFullName(transaction.from),
              amount: formatEurosFromCents(transaction.totalPriceInclVat.amount, i18n.language),
            })}
          </p>
          <ul className="flex flex-col gap-1">
            {transaction.subTransactions.map((sub) => (
              <li key={sub.id}>
                {t('deleteTransaction.sellerDebit', {
                  name: userFullName(sub.to),
                  amount: formatEurosFromCents(sub.totalPriceInclVat.amount, i18n.language),
                })}
              </li>
            ))}
          </ul>
        </div>
        <SellerPayoutWarnings warnings={sellerPayoutWarnings} />
        {errorKey ? (
          <Alert variant="destructive">
            {t(`transaction.errors.${errorKey}`, {
              name: userFullName(transaction.from),
            })}
          </Alert>
        ) : null}
        <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
          <Button disabled={deleting} onClick={onClose} variant="outline">
            {t('actions.cancel')}
          </Button>
          <Button disabled={deleting} onClick={() => void handleDelete()} variant="destructive">
            {deleting ? t('actions.deleting') : t('transactionDetail.delete')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
