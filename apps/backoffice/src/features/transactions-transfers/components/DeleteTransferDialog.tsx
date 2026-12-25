import type { TransferResponse } from '@sudosos/api';
import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEurosFromCents, userFullName } from '../../../lib/format.pure';
import { apiErrorCode, mapTransferError } from '../hooks/transferForm.pure';

const DELETE_ERROR_CODES = ['TRANSFER_REFERENCED', 'TRANSFER_NOT_FOUND', 'TRANSFER_ALREADY_REVERSED', 'USER_DELETED'];

export interface DeleteTransferDialogProps {
  transfer: TransferResponse;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteTransferDialog({ transfer, onClose, onConfirm }: DeleteTransferDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const [deleting, setDeleting] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const amount = formatEurosFromCents(transfer.amountInclVat.amount, i18n.language);

  async function handleDelete(): Promise<void> {
    setDeleting(true);
    setErrorKey(null);
    try {
      await onConfirm();
    } catch (error) {
      const code = apiErrorCode(error);
      if (code !== null && DELETE_ERROR_CODES.includes(code)) {
        setErrorKey(`transfer.errors.${code}`);
      } else {
        setErrorKey(mapTransferError(error).key);
      }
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
            <span data-proof-mask="fixed">{t('deleteTransfer.title', { id: transfer.id })}</span>
          </DialogTitle>
          <DialogDescription>{t('deleteTransfer.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 text-sm">
          {transfer.from ? (
            <p>
              {t('deleteTransfer.fromBalance', {
                name: userFullName(transfer.from),
                amount,
              })}
            </p>
          ) : null}
          {transfer.to ? (
            <p>
              {t('deleteTransfer.toBalance', {
                name: userFullName(transfer.to),
                amount,
              })}
            </p>
          ) : null}
          <p className="text-muted-foreground">{t('deleteTransfer.finesNote')}</p>
        </div>
        {errorKey ? <Alert variant="destructive">{t(errorKey)}</Alert> : null}
        <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
          <Button disabled={deleting} onClick={onClose} variant="outline">
            {t('actions.cancel')}
          </Button>
          <Button disabled={deleting} onClick={() => void handleDelete()} variant="destructive">
            {deleting ? t('actions.deleting') : t('transferDetail.delete')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
