import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  formatMoney,
} from '@sudosos/ui';
import type { InvoiceResponse } from '@sudosos/api';
import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { recipientName } from '../../hooks/recipient.pure';

export interface CancelInvoiceDialogProps {
  invoice: InvoiceResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  titleRef: RefObject<HTMLElement | null>;
  triggerRef: RefObject<HTMLElement | null>;
  onConfirm: () => Promise<boolean>;
}

export function CancelInvoiceDialog({
  invoice,
  open,
  onOpenChange,
  pending,
  titleRef,
  triggerRef,
  onConfirm,
}: CancelInvoiceDialogProps) {
  const { t } = useTranslation();
  const cancelledRef = useRef(false);

  async function confirm() {
    cancelledRef.current = await onConfirm();
    onOpenChange(false);
  }

  return (
    <Dialog onOpenChange={(next) => (pending ? undefined : onOpenChange(next))} open={open}>
      <DialogContent
        closeLabel={t('invoices.detail.cancelDialog.close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = cancelledRef.current ? titleRef.current : triggerRef.current;
          cancelledRef.current = false;
          target?.focus();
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
          <Button disabled={pending} onClick={() => onOpenChange(false)} size="sm" variant="outline">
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
