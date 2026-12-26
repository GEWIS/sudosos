import { ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { PersonChangeError } from '../hooks/people.pure';
import type { SelfLockout } from '../hooks/self-lockout.pure';
import { useSelfLockoutText } from '../hooks/useRoleText';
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
  if (personName === null) return null;
  const description = lockout
    ? selfLockoutText(lockout, roleName)
    : t('removePerson.body', { role: roleName, name: personName });

  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('actions.cancel')}
      closeLabel={t('close')}
      confirmLabel={lockout ? t('selfLockout.confirm') : t('removePerson.submit')}
      description={description}
      onConfirm={onConfirm}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
      open
      title={t('removePerson.title')}
    >
      <PersonChangeAlert error={error} />
    </ConfirmDialog>
  );
}
