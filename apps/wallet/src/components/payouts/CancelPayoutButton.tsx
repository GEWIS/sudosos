import { payoutErrorKey, useCancelPayoutRequest, type PayoutErrorKey } from '@sudosos/api';
import { Button, ConfirmDialog } from '@sudosos/ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface CancelPayoutButtonProps {
  requestId: number;
  onCancelled: () => void;
  onFailed: (error: PayoutErrorKey) => void;
}

export function CancelPayoutButton({ requestId, onCancelled, onFailed }: CancelPayoutButtonProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  const cancel = useCancelPayoutRequest(requestId);
  const [open, setOpen] = useState(false);
  const sending = useRef(false);
  const pending = cancel.isPending;

  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    try {
      await cancel.mutateAsync({ path: { id: requestId } });
      setOpen(false);
      onCancelled();
    } catch (error) {
      setOpen(false);
      onFailed(payoutErrorKey(error));
    } finally {
      sending.current = false;
    }
  }

  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('cancel.keep')}
      closeLabel={t('close')}
      confirmLabel={t('cancel.confirm')}
      description={t('cancel.description')}
      layout="sheet"
      onConfirm={() => void confirm()}
      onOpenChange={setOpen}
      open={open}
      title={t('cancel.title')}
      trigger={
        <Button className="h-11" variant="outline">
          {t('cancel.action')}
        </Button>
      }
    />
  );
}
