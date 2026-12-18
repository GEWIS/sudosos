import { zodResolver } from '@hookform/resolvers/zod';
import { useGewisLdapLogin } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import { useForm } from 'react-hook-form';
import { loginErrorKey } from '../errors';
import { fieldError, useAuthTranslation } from '../i18n';
import { gewisLdapLoginSchema, type GewisLdapLoginInput } from '../schemas';

export interface GewisLdapLoginFormProps {
  onSignedIn?: () => void;
  submitVariant?: 'primary' | 'secondary';
}

export function GewisLdapLoginForm({
  onSignedIn,
  submitVariant = 'primary',
}: GewisLdapLoginFormProps) {
  const t = useAuthTranslation();
  const login = useGewisLdapLogin();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<GewisLdapLoginInput>({
    resolver: zodResolver(gewisLdapLoginSchema),
    defaultValues: { accountName: '', password: '' },
  });

  const onSubmit = handleSubmit((values) => login.mutate({ body: values }, { onSuccess: onSignedIn }));

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      {login.error ? (
        <Alert variant="destructive">{t(loginErrorKey(login.error, 'ldap'))}</Alert>
      ) : null}
      <FormField
        error={fieldError(t, errors.accountName?.message)}
        id="ldap-account-name"
        label={t('ldap.accountName')}
      >
        <Input autoComplete="username" {...register('accountName')} />
      </FormField>
      <FormField
        error={fieldError(t, errors.password?.message)}
        id="ldap-password"
        label={t('ldap.password')}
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
        {login.isPending ? t('ldap.submitting') : t('ldap.submit')}
      </Button>
    </form>
  );
}
