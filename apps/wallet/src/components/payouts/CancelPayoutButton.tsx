import { payoutErrorKey, useCancelPayoutRequest, type PayoutErrorKey } from '@sudosos/api';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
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
    <Dialog onOpenChange={(next) => (pending ? undefined : setOpen(next))} open={open}>
      <DialogTrigger asChild>
        <Button className="h-11" variant="outline">
          {t('cancel.action')}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('close')} layout="sheet">
        <DialogTitle className="pr-10">{t('cancel.title')}</DialogTitle>
        <DialogDescription className="mt-3 text-base text-foreground">{t('cancel.description')}</DialogDescription>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button className="h-11" disabled={pending} variant="outline">
              {t('cancel.keep')}
            </Button>
          </DialogClose>
          <Button aria-busy={pending || undefined} className="h-11" disabled={pending} onClick={() => void confirm()} variant="destructive">
            {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
            {t('cancel.confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
