import { Alert, ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { RoleChangeError } from '../hooks/role-form.pure';
import type { SelfLockout } from '../hooks/self-lockout.pure';
import { useJoinNames, useSelfLockoutText } from '../hooks/useRoleText';

export interface DeleteRoleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleName: string;
  peopleCount: number | null;
  permissionCount: number;
  cashierPointsOfSale: readonly string[];
  lockout: SelfLockout | null;
  pending: boolean;
  error: RoleChangeError | null;
  onConfirm: () => void;
}

export function DeleteRoleDialog({
  open,
  onOpenChange,
  roleName,
  peopleCount,
  permissionCount,
  cashierPointsOfSale,
  lockout,
  pending,
  error,
  onConfirm,
}: DeleteRoleDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const joinNames = useJoinNames();
  const selfLockoutText = useSelfLockoutText();
  const permissions = t('delete.permissions', { count: permissionCount });
  const body = [
    peopleCount === null
      ? t('delete.bodyUnknownCount', { permissions })
      : t('delete.body', { count: peopleCount, permissions }),
    cashierPointsOfSale.length > 0
      ? t('delete.cashier', { pointsOfSale: joinNames(cashierPointsOfSale) })
      : null,
    t('delete.irreversible'),
    lockout ? selfLockoutText(lockout, roleName) : null,
  ]
    .filter((sentence) => sentence !== null)
    .join(' ');

  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('actions.cancel')}
      closeLabel={t('close')}
      confirmLabel={lockout ? t('selfLockout.confirm') : t('delete.submit')}
      description={body}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      open={open}
      title={t('delete.title', { name: roleName })}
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
