import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export type SettlementConfirmAction = 'reconcile' | 'reverse';

export interface ConfirmSettlementActionDialogProps {
  action: SettlementConfirmAction | null;
  number: string;
  organName: string;
  settledFormatted: string;
  liveFormatted: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (action: SettlementConfirmAction) => void;
}

export function ConfirmSettlementActionDialog({
  action,
  number,
  organName,
  settledFormatted,
  liveFormatted,
  busy,
  onClose,
  onConfirm,
}: ConfirmSettlementActionDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const open = action !== null;

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) onClose();
      }}
      open={open}
    >
      <DialogContent closeLabel={t('actions.close')}>
        {action === 'reconcile' ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('dialogs.reconcileTitle', { number })}</DialogTitle>
              <DialogDescription>
                {t('dialogs.reconcileDescription', {
                  settled: settledFormatted,
                  live: liveFormatted,
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2 pt-2">
              <Button disabled={busy} onClick={onClose} type="button" variant="outline">
                {t('actions.cancel')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => onConfirm('reconcile')}
                type="button"
                variant="primary"
              >
                {t('actions.confirmReconcile')}
              </Button>
            </div>
          </>
        ) : action === 'reverse' ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('dialogs.reverseTitle', { number })}</DialogTitle>
              <DialogDescription>
                {t('dialogs.reverseDescription', {
                  amount: settledFormatted,
                  organ: organName,
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2 pt-2">
              <Button disabled={busy} onClick={onClose} type="button" variant="outline">
                {t('actions.cancel')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => onConfirm('reverse')}
                type="button"
                variant="destructive"
              >
                {t('actions.confirmReverse')}
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
