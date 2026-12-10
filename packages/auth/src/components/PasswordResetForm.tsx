import { zodResolver } from '@hookform/resolvers/zod';
import { useResetPasswordWithToken } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { passwordResetErrorKey } from '../errors';
import { fieldError, useAuthTranslation } from '../i18n';
import { passwordResetSchema, type PasswordResetInput } from '../schemas';

export interface PasswordResetFormProps {
  accountMail: string;
  token: string;
  onReset?: () => void;
  successAction?: ReactNode;
  failureAction?: ReactNode;
}

export function PasswordResetForm({
  accountMail,
  token,
  onReset,
  successAction,
  failureAction,
}: PasswordResetFormProps) {
  const t = useAuthTranslation();
  const reset = useResetPasswordWithToken();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PasswordResetInput>({
    resolver: zodResolver(passwordResetSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  if (reset.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="success">{t('reset.success')}</Alert>
        {successAction}
      </div>
    );
  }

  const errorKey = reset.error ? passwordResetErrorKey(reset.error) : null;
  if (errorKey === 'reset.expired' || errorKey === 'reset.invalid') {
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="destructive">{t(errorKey)}</Alert>
        {failureAction}
      </div>
    );
  }

  const onSubmit = handleSubmit(({ password }) =>
    reset.mutate({ body: { accountMail, token, password } }, { onSuccess: onReset }),
  );

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      {errorKey ? <Alert variant="destructive">{t(errorKey)}</Alert> : null}
      <FormField
        description={t('reset.passwordHint')}
        error={fieldError(t, errors.password?.message)}
        id="reset-password"
        label={t('reset.password')}
      >
        <Input autoComplete="new-password" type="password" {...register('password')} />
      </FormField>
      <FormField
        error={fieldError(t, errors.confirmPassword?.message)}
        id="reset-confirm-password"
        label={t('reset.confirmPassword')}
      >
        <Input autoComplete="new-password" type="password" {...register('confirmPassword')} />
      </FormField>
      <Button className="w-full" disabled={reset.isPending} type="submit">
        {reset.isPending ? t('reset.submitting') : t('reset.submit')}
      </Button>
    </form>
  );
}
