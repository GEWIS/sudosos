import type { RoleResponse } from '@sudosos/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { RoleSaveError } from '../hooks/role-form.pure';
import { RoleNameForm } from './RoleNameForm';

export interface CreateRoleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingRoles: readonly Pick<RoleResponse, 'id' | 'name'>[];
  pending: boolean;
  error: RoleSaveError | null;
  onSubmit: (name: string) => void;
}

export function CreateRoleDialog({
  open,
  onOpenChange,
  existingRoles,
  pending,
  error,
  onSubmit,
}: CreateRoleDialogProps) {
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
          <DialogTitle>{t('create.title')}</DialogTitle>
        </DialogHeader>
        <RoleNameForm
          error={error}
          existingRoles={existingRoles}
          initialName=""
          label={t('create.name')}
          notice={<p className="text-xs text-muted-foreground">{t('create.help')}</p>}
          onCancel={() => onOpenChange(false)}
          onSubmit={onSubmit}
          pending={pending}
          requireChange={false}
          submitLabel={t('create.submit')}
        />
      </DialogContent>
    </Dialog>
  );
}
