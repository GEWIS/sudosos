import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { PersonChangeError } from '../hooks/people.pure';
import type { SelfLockout } from '../hooks/self-lockout.pure';
import { useSelfLockoutText } from '../hooks/useRoleText';
import { ConfirmActions } from './ConfirmActions';
import { PersonChangeAlert } from './PersonChangeAlert';

export interface RemovePersonDialogProps {
  personName: string | null;
  lockout: SelfLockout | null;
  roleName: string;
  pending: boolean;
  error: PersonChangeError | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function RemovePersonDialog({
  personName,
  lockout,
  roleName,
  pending,
  error,
  onConfirm,
  onCancel,
}: RemovePersonDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const selfLockoutText = useSelfLockoutText();
  const description = lockout
    ? selfLockoutText(lockout, roleName)
    : personName
      ? t('removePerson.body', { role: roleName, name: personName })
      : null;

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !pending) onCancel();
      }}
      open={personName !== null}
    >
      <DialogContent closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('removePerson.title')}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 flex flex-col gap-4">
          <PersonChangeAlert error={error} />
          <ConfirmActions
            cancelLabel={t('actions.cancel')}
            confirmLabel={lockout ? t('selfLockout.confirm') : t('removePerson.submit')}
            onCancel={onCancel}
            onConfirm={onConfirm}
            pending={pending}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
