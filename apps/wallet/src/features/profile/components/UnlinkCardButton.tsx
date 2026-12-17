import {
  Alert,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UnlinkControl } from '../hooks/useTillActions';

export type UnlinkCardButtonProps = UnlinkControl;

export function UnlinkCardButton({ open, onOpenChange, pending, failed, onConfirm }: UnlinkCardButtonProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button className="min-h-11" variant="link">
          {t('till.unlink')}
        </Button>
      </DialogTrigger>
      <DialogContent layout="sheet" closeLabel={t('close')}>
        <DialogTitle className="pr-10">{t('till.unlink')}</DialogTitle>
        <DialogDescription className="mt-3 text-base text-foreground">{t('till.unlinkConfirm')}</DialogDescription>
        {failed ? (
          <Alert className="mt-4" variant="destructive">
            {t('saveFailed')}
          </Alert>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button className="h-11" disabled={pending} variant="outline">
              {t('till.cancel')}
            </Button>
          </DialogClose>
          <Button
            aria-busy={pending || undefined}
            aria-disabled={pending || undefined}
            className="h-11 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={onConfirm}
            variant="destructive"
          >
            {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
            {t('till.unlinkAction')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
