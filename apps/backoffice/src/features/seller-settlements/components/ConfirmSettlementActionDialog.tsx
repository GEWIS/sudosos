import { ConfirmDialog } from '@sudosos/ui';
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
  if (action === null) return null;

  const reconciling = action === 'reconcile';
  return (
    <ConfirmDialog
      busy={busy}
      cancelLabel={t('actions.cancel')}
      closeLabel={t('actions.close')}
      confirmLabel={t(reconciling ? 'actions.confirmReconcile' : 'actions.confirmReverse')}
      description={
        reconciling
          ? t('dialogs.reconcileDescription', {
              settled: settledFormatted,
              live: liveFormatted,
            })
          : t('dialogs.reverseDescription', {
              amount: settledFormatted,
              organ: organName,
            })
      }
      onConfirm={() => onConfirm(action)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      open
      title={t(reconciling ? 'dialogs.reconcileTitle' : 'dialogs.reverseTitle', { number })}
      tone={reconciling ? 'primary' : 'destructive'}
    />
  );
}
