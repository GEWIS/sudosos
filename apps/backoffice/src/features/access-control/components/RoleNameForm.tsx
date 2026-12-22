import { zodResolver } from '@hookform/resolvers/zod';
import type { RoleResponse } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  isRoleNameTaken,
  roleNameFormSchema,
  type RoleNameFormValues,
  type RoleSaveError,
} from '../hooks/role-form.pure';

export interface RoleNameFormProps {
  initialName: string;
  ownRoleId?: number;
  existingRoles: readonly Pick<RoleResponse, 'id' | 'name'>[];
  requireChange: boolean;
  pending: boolean;
  error: RoleSaveError | null;
  label: string;
  submitLabel: string;
  notice: ReactNode;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}

export function RoleNameForm({
  initialName,
  ownRoleId,
  existingRoles,
  requireChange,
  pending,
  error,
  label,
  submitLabel,
  notice,
  onSubmit,
  onCancel,
}: RoleNameFormProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const id = useId();
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RoleNameFormValues>({
    resolver: zodResolver(roleNameFormSchema),
    defaultValues: { name: initialName },
  });
  const name = useWatch({ control, name: 'name' });
  const unchanged = requireChange && name.trim() === initialName;

  function submit(values: RoleNameFormValues) {
    if (isRoleNameTaken(existingRoles, values.name, ownRoleId)) {
      setError('name', { message: 'nameTaken' });
      return;
    }
    onSubmit(values.name);
  }

  const validationKey = errors.name?.message ?? (error === 'name-taken' ? 'nameTaken' : undefined);

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        if (pending || unchanged) event.preventDefault();
        else void handleSubmit(submit)(event);
      }}
    >
      <FormField
        error={validationKey ? t(`validation.${validationKey}`) : undefined}
        id={`${id}-name`}
        label={label}
      >
        <Input autoComplete="off" readOnly={pending} {...register('name')} />
      </FormField>

      {notice}

      {error === 'failed' ? <Alert variant="destructive">{t('errors.saveFailed')}</Alert> : null}
      {error === 'changed-concurrently' ? (
        <Alert variant="warning">{t('errors.changedConcurrently')}</Alert>
      ) : null}

      <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
        <Button disabled={pending} onClick={onCancel} type="button" variant="outline">
          {t('actions.cancel')}
        </Button>
        <Button
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          disabled={unchanged}
          type="submit"
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : null}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
