import { ConfirmDialog, formatMoney } from '@sudosos/ui';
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
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('invoices.detail.cancelDialog.keep')}
      closeLabel={t('invoices.detail.cancelDialog.close')}
      confirmLabel={t('invoices.detail.cancelDialog.confirm')}
      description={t('invoices.detail.cancelDialog.description', {
        amount: formatMoney(invoice.totalInclVat.amount),
        name: recipientName(invoice.to),
      })}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const target = cancelledRef.current ? titleRef.current : triggerRef.current;
        cancelledRef.current = false;
        target?.focus();
      }}
      onConfirm={() => void confirm()}
      onOpenChange={onOpenChange}
      open={open}
      title={t('invoices.detail.cancelDialog.title')}
      tone="destructive"
    />
  );
}
