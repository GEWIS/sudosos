import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  formatMoney,
} from '@sudosos/ui';
import type { InvoiceResponse } from '@sudosos/api';
import { Ban } from 'lucide-react';
import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { recipientName } from '../../hooks/recipient.pure';

export interface CancelInvoiceDialogProps {
  invoice: InvoiceResponse;
  cancellable: boolean;
  disabled: boolean;
  pending: boolean;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onConfirm: () => Promise<boolean>;
}

export function CancelInvoiceDialog({
  invoice,
  cancellable,
  disabled,
  pending,
  fallbackFocusRef,
  onConfirm,
}: CancelInvoiceDialogProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const cancelledRef = useRef(false);

  async function confirm() {
    cancelledRef.current = await onConfirm();
    setOpen(false);
  }

  return (
    <Dialog onOpenChange={(next) => (pending ? undefined : setOpen(next))} open={open}>
      {cancellable ? (
        <DialogTrigger asChild>
          <Button disabled={disabled} variant="outline">
            <Ban aria-hidden="true" className="size-4 text-destructive" />
            {t('invoices.detail.actions.cancel')}
          </Button>
        </DialogTrigger>
      ) : null}
      <DialogContent
        closeLabel={t('invoices.detail.cancelDialog.close')}
        onCloseAutoFocus={(event) => {
          if (cancellable && !cancelledRef.current) return;
          event.preventDefault();
          fallbackFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('invoices.detail.cancelDialog.title')}</DialogTitle>
          <DialogDescription>
            {t('invoices.detail.cancelDialog.description', {
              amount: formatMoney(invoice.totalInclVat.amount),
              name: recipientName(invoice.to),
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
          <Button disabled={pending} onClick={() => setOpen(false)} size="sm" variant="outline">
            {t('invoices.detail.cancelDialog.keep')}
          </Button>
          <Button disabled={pending} onClick={() => void confirm()} size="sm" variant="destructive">
            {t('invoices.detail.cancelDialog.confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
