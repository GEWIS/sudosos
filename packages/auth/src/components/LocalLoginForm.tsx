import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalLogin } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import { useForm } from 'react-hook-form';
import { loginErrorKey } from '../errors';
import { fieldError, useAuthTranslation } from '../i18n';
import { localLoginSchema, type LocalLoginInput } from '../schemas';

export interface LocalLoginFormProps {
  onSignedIn?: () => void;
  submitVariant?: 'primary' | 'secondary';
}

export function LocalLoginForm({ onSignedIn, submitVariant = 'primary' }: LocalLoginFormProps) {
  const t = useAuthTranslation();
  const login = useLocalLogin();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LocalLoginInput>({
    resolver: zodResolver(localLoginSchema),
    defaultValues: { accountMail: '', password: '' },
  });

  const onSubmit = handleSubmit((values) => login.mutate({ body: values }, { onSuccess: onSignedIn }));

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      {login.error ? <Alert variant="destructive">{t(loginErrorKey(login.error))}</Alert> : null}
      <FormField
        error={fieldError(t, errors.accountMail?.message)}
        id="local-account-mail"
        label={t('local.email')}
      >
        <Input autoComplete="username" type="email" {...register('accountMail')} />
      </FormField>
      <FormField
        error={fieldError(t, errors.password?.message)}
        id="local-password"
        label={t('local.password')}
      >
        <Input autoComplete="current-password" type="password" {...register('password')} />
      </FormField>
      <Button
        className="w-full"
        disabled={login.isPending}
        size="lg"
        type="submit"
        variant={submitVariant}
      >
        {login.isPending ? t('local.submitting') : t('local.submit')}
      </Button>
    </form>
  );
}
