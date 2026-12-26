import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  FormField,
  Input,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { emailFormSchema, type EmailFormInput } from '../hooks/email-form.pure';
import type { EmailControl } from '../hooks/useEmailChange';

export type ChangeEmailDialogProps = EmailControl & { trigger: ReactElement };

export function ChangeEmailDialog({ open, onOpenChange, pending, problem, onSubmit, trigger }: ChangeEmailDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Dialog busy={pending} open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent layout="sheet" aria-describedby={undefined} closeLabel={t('close')}>
        <DialogTitle className="pr-10">{t('email.changeEmail')}</DialogTitle>
        <EmailForm pending={pending} problem={problem} onSubmit={onSubmit} />
      </DialogContent>
    </Dialog>
  );
}

function EmailForm({ pending, problem, onSubmit }: Pick<EmailControl, 'pending' | 'problem' | 'onSubmit'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const id = useId();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EmailFormInput>({
    resolver: zodResolver(emailFormSchema),
    defaultValues: { currentPassword: '', email: '' },
  });

  return (
    <form
      className="mt-5 grid gap-4"
      noValidate
      onSubmit={(event) => {
        if (pending) event.preventDefault();
        else void handleSubmit(({ currentPassword, email }) => onSubmit(currentPassword, email))(event);
      }}
    >
      <FormField
        id={`${id}-current-password`}
        label={t('password.currentPassword')}
        error={errors.currentPassword?.message && t(errors.currentPassword.message)}
      >
        <Input
          autoComplete="current-password"
          className="h-11 text-base"
          readOnly={pending}
          type="password"
          {...register('currentPassword')}
        />
      </FormField>
      <FormField
        id={`${id}-email`}
        label={t('email.newEmail')}
        error={errors.email?.message && t(errors.email.message)}
      >
        <Input autoComplete="email" className="h-11 text-base" readOnly={pending} type="email" {...register('email')} />
      </FormField>
      {problem && !errors.currentPassword && !errors.email ? <Alert variant="destructive">{t(problem)}</Alert> : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button className="h-11" disabled={pending} type="button" variant="outline">
            {t('email.cancel')}
          </Button>
        </DialogClose>
        <Button
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
          className="h-11 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          type="submit"
        >
          {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
          {t('email.changeEmail')}
        </Button>
      </DialogFooter>
    </form>
  );
}
