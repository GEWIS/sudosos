import { Alert, ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { PermissionKey } from '../hooks/permission-rows.pure';
import type { RoleChangeError } from '../hooks/role-form.pure';
import type { SelfLockout } from '../hooks/self-lockout.pure';
import { usePermissionText, useSelfLockoutText } from '../hooks/useRoleText';

export interface RemovePermissionDialogProps {
  permission: PermissionKey | null;
  lockout: SelfLockout | null;
  roleName: string;
  pending: boolean;
  error: RoleChangeError | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function RemovePermissionDialog({
  permission,
  lockout,
  roleName,
  pending,
  error,
  onConfirm,
  onCancel,
}: RemovePermissionDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const permissionText = usePermissionText();
  const selfLockoutText = useSelfLockoutText();
  if (permission === null) return null;
  const text = permissionText(permission);
  const description = lockout
    ? selfLockoutText(lockout, roleName)
    : t('removePermission.body', {
        action: text.action,
        scope: text.scope,
        resource: text.resource,
        role: roleName,
      });

  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('actions.cancel')}
      closeLabel={t('close')}
      confirmLabel={lockout ? t('selfLockout.confirm') : t('removePermission.submit')}
      description={description}
      onConfirm={onConfirm}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
      open
      title={t('removePermission.title')}
    >
      {error === 'failed' ? <Alert variant="destructive">{t('errors.saveFailed')}</Alert> : null}
      {error === 'changed-concurrently' ? (
        <Alert variant="warning">{t('errors.changedConcurrently')}</Alert>
      ) : null}
      {error === 'management-lockout' ? (
        <Alert variant="destructive">{t('errors.managementLockout')}</Alert>
      ) : null}
    </ConfirmDialog>
  );
}
