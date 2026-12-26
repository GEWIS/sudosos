import { Alert, ConfirmDialog } from '@sudosos/ui';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { UnlinkControl } from '../hooks/useTillActions';

export type UnlinkCardButtonProps = UnlinkControl & { trigger: ReactElement };

export function UnlinkCardButton({ open, onOpenChange, pending, failed, onConfirm, trigger }: UnlinkCardButtonProps) {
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
      trigger={trigger}
    >
      {failed ? <Alert variant="destructive">{t('saveFailed')}</Alert> : null}
    </ConfirmDialog>
  );
}
