import type { UserResponse } from '@sudosos/api';
import { Alert, ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import {
  formatUserFullName,
  reopenActivation,
  type ReopenProblem,
} from '../hooks/users.pure';

export interface ReopenAccountDialogProps {
  open: boolean;
  user: UserResponse;
  pending: boolean;
  problem: ReopenProblem | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function ReopenAccountDialog({
  open,
  user,
  pending,
  problem,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
}: ReopenAccountDialogProps) {
  const { t } = useTranslation();

  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('users.actions.cancel')}
      closeLabel={t('users.actions.close')}
      confirmDisabled={problem === 'notDeleted'}
      confirmLabel={t('users.actions.reopenAccount')}
      description={t('users.reopen.confirmBody')}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      open={open}
      pendingLabel={t('users.reopen.pending')}
      title={t('users.reopen.confirmTitle', { name: formatUserFullName(user) })}
      tone="primary"
    >
      <ul className="list-disc space-y-1.5 pl-5 text-sm">
        <li>{t(`users.reopen.activation.${reopenActivation(user)}`)}</li>
        <li>{t('users.reopen.debt')}</li>
        <li>{t('users.reopen.nfc')}</li>
      </ul>
      {problem ? (
        <Alert variant="destructive">{t(`users.reopen.errors.${problem}`)}</Alert>
      ) : null}
    </ConfirmDialog>
  );
}
