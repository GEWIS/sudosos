import type { RoleResponse } from '@sudosos/api';
import { Alert, Dialog, DialogContent, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { RoleSaveError } from '../hooks/role-form.pure';
import { RoleNameForm } from './RoleNameForm';

export interface RenameRoleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: Pick<RoleResponse, 'id' | 'name'>;
  existingRoles: readonly Pick<RoleResponse, 'id' | 'name'>[];
  pending: boolean;
  error: RoleSaveError | null;
  onSubmit: (name: string) => void;
}

export function RenameRoleDialog({
  open,
  onOpenChange,
  role,
  existingRoles,
  pending,
  error,
  onSubmit,
}: RenameRoleDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!pending) onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent aria-describedby={undefined} closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('rename.title')}</DialogTitle>
        </DialogHeader>
        <RoleNameForm
          error={error}
          existingRoles={existingRoles}
          initialName={role.name}
          label={t('rename.name')}
          notice={
            <Alert role="note" variant="warning">
              {t('rename.warning')}
            </Alert>
          }
          onCancel={() => onOpenChange(false)}
          onSubmit={onSubmit}
          ownRoleId={role.id}
          pending={pending}
          requireChange
          submitLabel={t('rename.submit')}
        />
      </DialogContent>
    </Dialog>
  );
}
