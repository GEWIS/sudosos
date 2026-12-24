import type { SessionUser } from '@sudosos/api';
import { Dialog, DialogContent, DialogTitle, type DialogContentProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { PayoutRequestForm } from './PayoutRequestForm';
import { payoutConsequences, type PayoutPurpose } from './payouts.pure';
import { usePayoutRequest } from './usePayoutRequest';

export interface PayoutRequestDialogProps {
  open: boolean;
  purpose: PayoutPurpose;
  user: SessionUser;
  active: boolean;
  cents: number;
  recheckWaiting: () => Promise<{ data?: object | null }>;
  onClose: () => void;
  onRequested: () => void;
  onRefusedForWaiting: () => void;
  onCloseAutoFocus: DialogContentProps['onCloseAutoFocus'];
}

export function PayoutRequestDialog({
  open,
  purpose,
  user,
  active,
  cents,
  onClose,
  onCloseAutoFocus,
  ...outcome
}: PayoutRequestDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  const { reset, ...request } = usePayoutRequest({
    userId: user.id,
    closeAccount: purpose === 'closeAccount',
    ...outcome,
  });

  function close() {
    if (request.pending) return;
    reset();
    onClose();
  }

  return (
    <Dialog onOpenChange={(next) => (next ? undefined : close())} open={open}>
      <DialogContent
        aria-describedby={undefined}
        closeLabel={t('close')}
        layout="sheet"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogTitle className="pr-10">{t(`form.titles.${purpose}`)}</DialogTitle>
        <PayoutRequestForm
          {...request}
          accountHolder={[user.firstName, user.lastName].filter(Boolean).join(' ')}
          cents={cents}
          consequences={payoutConsequences(purpose, { active, type: user.type })}
        />
      </DialogContent>
    </Dialog>
  );
}
