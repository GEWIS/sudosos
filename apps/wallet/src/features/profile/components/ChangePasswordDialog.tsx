import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  FormField,
  Input,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { passwordFormSchema, type PasswordFormInput } from '../hooks/password-form.pure';
import type { PasswordControl } from '../hooks/usePasswordChange';

export type ChangePasswordDialogProps = PasswordControl & { trigger: ReactElement };

export function ChangePasswordDialog({
  open,
  onOpenChange,
  pending,
  failed,
  wrongCurrentPassword,
  onSubmit,
  trigger,
}: ChangePasswordDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Dialog busy={pending} open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent layout="sheet" aria-describedby={undefined} closeLabel={t('close')}>
        <DialogTitle className="pr-10">{t('password.changePassword')}</DialogTitle>
        <PasswordForm
          pending={pending}
          failed={failed}
          wrongCurrentPassword={wrongCurrentPassword}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  );
}

function PasswordForm({
  pending,
  failed,
  wrongCurrentPassword,
  onSubmit,
}: Pick<PasswordControl, 'pending' | 'failed' | 'wrongCurrentPassword' | 'onSubmit'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const id = useId();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PasswordFormInput>({
    resolver: zodResolver(passwordFormSchema),
    defaultValues: { currentPassword: '', password: '', repeat: '' },
  });
  const field = { type: 'password', autoComplete: 'new-password', className: 'h-11 text-base' } as const;

  return (
    <form
      className="mt-5 grid gap-4"
      noValidate
      onSubmit={(event) => {
        if (pending) event.preventDefault();
        else void handleSubmit(({ currentPassword, password }) => onSubmit(currentPassword, password))(event);
      }}
    >
      <FormField
        id={`${id}-current-password`}
        label={t('password.currentPassword')}
        error={errors.currentPassword?.message && t(errors.currentPassword.message)}
      >
        <Input
          type="password"
          autoComplete="current-password"
          className="h-11 text-base"
          readOnly={pending}
          {...register('currentPassword')}
        />
      </FormField>
      <FormField
        id={`${id}-password`}
        label={t('password.newPassword')}
        description={errors.password ? undefined : t('password.passwordRule')}
        error={errors.password?.message && t(errors.password.message)}
      >
        <Input {...field} readOnly={pending} {...register('password')} />
      </FormField>
      <FormField
        id={`${id}-repeat`}
        label={t('password.repeatPassword')}
        error={errors.repeat?.message && t(errors.repeat.message)}
      >
        <Input {...field} readOnly={pending} {...register('repeat')} />
      </FormField>
      {failed ? (
        <Alert variant="destructive">
          {wrongCurrentPassword ? t('password.currentPasswordWrong') : t('saveFailed')}
        </Alert>
      ) : null}
      <Button
        aria-busy={pending || undefined}
        aria-disabled={pending || undefined}
        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        size="lg"
        type="submit"
      >
        {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
        {t('password.changePassword')}
      </Button>
    </form>
  );
}
