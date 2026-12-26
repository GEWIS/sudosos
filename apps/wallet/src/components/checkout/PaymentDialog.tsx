import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogTitle, Money } from '@sudosos/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { confirmFailure, type ConfirmFailure } from './confirm-failure.pure';
import type { Payment } from './stripe-checkout';

export interface PaymentDialogProps {
  payment: Payment;
  onClose: () => void;
  focus: () => void;
  onConfirm?: () => void;
  onInterrupted?: (outcome: 'closed' | 'unknown') => void;
}

export function PaymentDialog({ payment, onClose, focus, onConfirm, onInterrupted }: PaymentDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'checkout' });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ConfirmFailure>();
  const mount = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const element = payment.elements.create('payment');
      element.mount(node);
      return () => element.destroy();
    },
    [payment],
  );

  async function attempt(): Promise<ConfirmFailure> {
    try {
      const { error } = await payment.stripe.confirmPayment({
        elements: payment.elements,
        confirmParams: { return_url: payment.returnUrl },
      });
      return confirmFailure(error);
    } catch {
      return { kind: 'unknown' };
    }
  }

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    onConfirm?.();
    const result = await attempt();
    setBusy(false);
    if (onInterrupted && (result.kind === 'closed' || result.kind === 'unknown')) onInterrupted(result.kind);
    else setFailure(result);
  }

  const isUncertain = failure?.kind === 'closed' || failure?.kind === 'unknown';
  return (
    <Dialog
      busy={busy}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('close')}
        className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focus();
        }}
      >
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>
          <Money cents={payment.amount} locale={i18n.language} />
        </DialogDescription>
        <div ref={mount} />
        {failure?.kind === 'incomplete' ? <Alert variant="destructive">{t('incomplete')}</Alert> : null}
        {failure?.kind === 'declined' ? (
          <Alert title={failure.reason ?? t('declined')} variant="destructive">
            {t('tryAnother')}
          </Alert>
        ) : null}
        {isUncertain ? (
          <>
            <Alert variant="warning">{t('unknown')}</Alert>
            <Button asChild>
              <a href={payment.returnUrl}>{t('check')}</a>
            </Button>
          </>
        ) : (
          <Button disabled={busy} aria-busy={busy} onClick={confirm} size="lg">
            {t(busy ? 'confirming' : 'confirm')}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
