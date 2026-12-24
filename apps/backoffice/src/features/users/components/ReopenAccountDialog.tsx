import type { UserResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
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
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent closeLabel={t('users.actions.close')} onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>
            {t('users.reopen.confirmTitle', { name: formatUserFullName(user) })}
          </DialogTitle>
          <DialogDescription>{t('users.reopen.confirmBody')}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>{t(`users.reopen.activation.${reopenActivation(user)}`)}</li>
          <li>{t('users.reopen.debt')}</li>
          <li>{t('users.reopen.nfc')}</li>
        </ul>
        {problem ? (
          <Alert variant="destructive">{t(`users.reopen.errors.${problem}`)}</Alert>
        ) : null}
        <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
          <Button disabled={pending} onClick={() => onOpenChange(false)} variant="outline">
            {t('users.actions.cancel')}
          </Button>
          <Button disabled={pending || problem === 'notDeleted'} onClick={onConfirm}>
            {pending ? t('users.reopen.pending') : t('users.actions.reopenAccount')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
