import {
  Alert,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { PermissionKey } from '../hooks/permission-rows.pure';
import type { RoleChangeError } from '../hooks/role-form.pure';
import type { SelfLockout } from '../hooks/self-lockout.pure';
import { usePermissionText, useSelfLockoutText } from '../hooks/useRoleText';
import { ConfirmActions } from './ConfirmActions';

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
  const text = permission ? permissionText(permission) : null;
  const description = lockout
    ? selfLockoutText(lockout, roleName)
    : text
      ? t('removePermission.body', {
          action: text.action,
          scope: text.scope,
          resource: text.resource,
          role: roleName,
        })
      : null;

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !pending) onCancel();
      }}
      open={permission !== null}
    >
      <DialogContent closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('removePermission.title')}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 flex flex-col gap-4">
          {error === 'failed' ? (
            <Alert variant="destructive">{t('errors.saveFailed')}</Alert>
          ) : null}
          {error === 'changed-concurrently' ? (
            <Alert variant="warning">{t('errors.changedConcurrently')}</Alert>
          ) : null}
          {error === 'management-lockout' ? (
            <Alert variant="destructive">{t('errors.managementLockout')}</Alert>
          ) : null}
          <ConfirmActions
            cancelLabel={t('actions.cancel')}
            confirmLabel={lockout ? t('selfLockout.confirm') : t('removePermission.submit')}
            onCancel={onCancel}
            onConfirm={onConfirm}
            pending={pending}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
