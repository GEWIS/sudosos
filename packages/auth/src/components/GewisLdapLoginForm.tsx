import { zodResolver } from '@hookform/resolvers/zod';
import { useGewisLdapLogin } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import { useForm } from 'react-hook-form';
import { loginErrorKey } from '../errors';
import { fieldError, useAuthTranslation } from '../i18n';
import { gewisLdapLoginSchema, type GewisLdapLoginInput } from '../schemas';

export interface GewisLdapLoginFormProps {
  onSignedIn?: () => void;
}

export function GewisLdapLoginForm({ onSignedIn }: GewisLdapLoginFormProps) {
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
    <form
      aria-labelledby="ldap-login-title"
      className="flex flex-col gap-4"
      noValidate
      onSubmit={onSubmit}
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold" id="ldap-login-title">
          {t('ldap.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('ldap.description')}</p>
      </div>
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
      <Button className="w-full" disabled={login.isPending} type="submit" variant="outline">
        {login.isPending ? t('ldap.submitting') : t('ldap.submit')}
      </Button>
    </form>
  );
}
