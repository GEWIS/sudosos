import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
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
    <Dialog onOpenChange={(next) => (isUnpairing ? undefined : onOpenChange(next))} open={open}>
      <DialogContent closeLabel={t('app.close')}>
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug">
            {t('points-of-sale.unpair.confirmTitle', { name })}
          </DialogTitle>
          <DialogDescription>
            {t('points-of-sale.unpair.hint')} {t('points-of-sale.unpair.confirmBody')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
          <Button
            disabled={isUnpairing}
            onClick={() => onOpenChange(false)}
            variant="outline"
          >
            {t('points-of-sale.actions.cancel')}
          </Button>
          <Button
            aria-busy={isUnpairing || undefined}
            disabled={isUnpairing}
            onClick={() => void onConfirm()}
            variant="destructive"
          >
            {isUnpairing
              ? t('points-of-sale.actions.unpairing')
              : t('points-of-sale.unpair.confirmAction')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
