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
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { passwordFormSchema, type PasswordFormInput } from '../hooks/password-form.pure';
import type { PasswordControl } from '../hooks/usePasswordChange';

export type ChangePasswordDialogProps = PasswordControl;

export function ChangePasswordDialog({ open, onOpenChange, pending, failed, onSubmit }: ChangePasswordDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button className="h-11">{t('signIn.changePassword')}</Button>
      </DialogTrigger>
      <DialogContent layout="sheet" aria-describedby={undefined} closeLabel={t('close')}>
        <DialogTitle className="pr-10">{t('signIn.changePassword')}</DialogTitle>
        <PasswordForm pending={pending} failed={failed} onSubmit={onSubmit} />
      </DialogContent>
    </Dialog>
  );
}

function PasswordForm({ pending, failed, onSubmit }: Pick<PasswordControl, 'pending' | 'failed' | 'onSubmit'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const id = useId();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PasswordFormInput>({
    resolver: zodResolver(passwordFormSchema),
    defaultValues: { password: '', repeat: '' },
  });
  const field = { type: 'password', autoComplete: 'new-password', className: 'h-11 text-base' } as const;

  return (
    <form
      className="mt-5 grid gap-4"
      noValidate
      onSubmit={(event) => {
        if (pending) event.preventDefault();
        else void handleSubmit(({ password }) => onSubmit(password))(event);
      }}
    >
      <FormField
        id={`${id}-password`}
        label={t('signIn.newPassword')}
        description={errors.password ? undefined : t('signIn.passwordRule')}
        error={errors.password?.message && t(errors.password.message)}
      >
        <Input {...field} readOnly={pending} {...register('password')} />
      </FormField>
      <FormField
        id={`${id}-repeat`}
        label={t('signIn.repeatPassword')}
        error={errors.repeat?.message && t(errors.repeat.message)}
      >
        <Input {...field} readOnly={pending} {...register('repeat')} />
      </FormField>
      {failed ? <Alert variant="destructive">{t('saveFailed')}</Alert> : null}
      <Button
        aria-busy={pending || undefined}
        aria-disabled={pending || undefined}
        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        size="lg"
        type="submit"
      >
        {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
        {t('signIn.changePassword')}
      </Button>
    </form>
  );
}
