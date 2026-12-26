import { Alert, Button, ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { UnlinkControl } from '../hooks/useTillActions';

export type UnlinkCardButtonProps = UnlinkControl;

export function UnlinkCardButton({ open, onOpenChange, pending, failed, onConfirm }: UnlinkCardButtonProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('till.cancel')}
      closeLabel={t('close')}
      confirmLabel={t('till.unlinkAction')}
      description={t('till.unlinkConfirm')}
      layout="sheet"
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      open={open}
      title={t('till.unlink')}
      trigger={
        <Button className="h-11" variant="outline">
          {t('till.unlink')}
        </Button>
      }
    >
      {failed ? <Alert variant="destructive">{t('saveFailed')}</Alert> : null}
    </ConfirmDialog>
  );
}
