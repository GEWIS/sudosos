import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { posErrorKey } from '../hooks/pos.pure';

export interface PosPairedDevicesProps {
  name: string;
  disabled: boolean;
  isUnpairing: boolean;
  onUnpair: () => Promise<unknown>;
}

export function PosPairedDevices({ name, disabled, isUnpairing, onUnpair }: PosPairedDevicesProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [unpaired, setUnpaired] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function askConfirmation() {
    setUnpaired(false);
    setError(null);
    setConfirmOpen(true);
  }

  async function confirm() {
    try {
      await onUnpair();
      setUnpaired(true);
    } catch (failure) {
      setError(failure);
    }
    setConfirmOpen(false);
  }

  return (
    <section aria-labelledby={titleId} className="space-y-3 border-t border-border/70 pt-4">
      <h3 className="text-sm font-medium text-foreground" id={titleId}>
        {t('points-of-sale.unpair.title')}
      </h3>
      {error ? (
        <Alert variant="destructive">{t(`points-of-sale.errors.${posErrorKey(error)}`)}</Alert>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <p
          className={
            unpaired ? 'text-xs font-medium text-success' : 'text-xs text-muted-foreground'
          }
          role="status"
        >
          {unpaired ? t('points-of-sale.unpair.done') : t('points-of-sale.unpair.hint')}
        </p>
        <Button
          className="shrink-0"
          disabled={disabled || isUnpairing}
          onClick={askConfirmation}
          size="sm"
          variant="outline"
        >
          {t('points-of-sale.actions.unpair')}
        </Button>
      </div>

      <Dialog onOpenChange={(next) => (isUnpairing ? undefined : setConfirmOpen(next))} open={confirmOpen}>
        <DialogContent closeLabel={t('app.close')}>
          <DialogHeader>
            <DialogTitle className="pr-8 leading-snug">
              {t('points-of-sale.unpair.confirmTitle', { name })}
            </DialogTitle>
            <DialogDescription>{t('points-of-sale.unpair.confirmBody')}</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              disabled={isUnpairing}
              onClick={() => setConfirmOpen(false)}
              variant="outline"
            >
              {t('points-of-sale.actions.cancel')}
            </Button>
            <Button
              aria-busy={isUnpairing || undefined}
              disabled={isUnpairing}
              onClick={() => void confirm()}
              variant="destructive"
            >
              {isUnpairing
                ? t('points-of-sale.actions.unpairing')
                : t('points-of-sale.unpair.confirmAction')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
