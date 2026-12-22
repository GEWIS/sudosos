import {
  Alert,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { RoleChangeError } from '../hooks/role-form.pure';
import type { SelfLockout } from '../hooks/self-lockout.pure';
import { useJoinNames, useSelfLockoutText } from '../hooks/useRoleText';
import { ConfirmActions } from './ConfirmActions';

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
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!pending) onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('delete.title', { name: roleName })}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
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
            confirmLabel={lockout ? t('selfLockout.confirm') : t('delete.submit')}
            onCancel={() => onOpenChange(false)}
            onConfirm={onConfirm}
            pending={pending}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
