import { ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface PosPairedDevicesProps {
  name: string;
  open: boolean;
  isUnpairing: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<unknown>;
}

export function PosPairedDevices({
  name,
  open,
  isUnpairing,
  onOpenChange,
  onConfirm,
}: PosPairedDevicesProps) {
  const { t } = useTranslation();

  return (
    <ConfirmDialog
      busy={isUnpairing}
      cancelLabel={t('points-of-sale.actions.cancel')}
      closeLabel={t('app.close')}
      confirmLabel={t('points-of-sale.unpair.confirmAction')}
      description={`${t('points-of-sale.unpair.hint')} ${t('points-of-sale.unpair.confirmBody')}`}
      onConfirm={() => void onConfirm()}
      onOpenChange={onOpenChange}
      open={open}
      pendingLabel={t('points-of-sale.actions.unpairing')}
      title={t('points-of-sale.unpair.confirmTitle', { name })}
    />
  );
}
