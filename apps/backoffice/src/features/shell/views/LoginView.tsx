import { useGewiswebPublicToken, useMaintenance } from '@sudosos/api';
import { GewisLdapLoginForm, GewiswebSignInButton, LocalLoginForm, MaintenanceNotice } from '@sudosos/auth';
import { Card, CardContent } from '@sudosos/ui';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { readNextParam } from '../../../layouts/route-access.pure';

export function LoginView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const next = readNextParam(useLocation().searchStr);
  const maintenance = useMaintenance();
  const gewisweb = useGewiswebPublicToken();
  const offerGewisweb = !maintenance.active && Boolean(gewisweb.data);

  return (
    <div className="flex w-full flex-col gap-6">
      <h1 className="text-center text-2xl font-bold tracking-[-0.025em]">{t('shell.login.title')}</h1>
      {maintenance.active ? <MaintenanceNotice /> : null}
      {maintenance.isPending || gewisweb.isPending ? (
        <p className="text-center text-sm text-muted-foreground" role="status">
          {t('app.loading')}
        </p>
      ) : (
        <>
          {offerGewisweb ? (
            <GewiswebSignInButton
              navigate={(href) => void navigate({ href, reloadDocument: true })}
              next={next}
            />
          ) : null}
          <div className="flex flex-col gap-4">
            {offerGewisweb ? (
              <p className="text-center text-sm font-medium text-muted-foreground">{t('shell.login.other')}</p>
            ) : null}
            <Card>
              <CardContent className="p-6">
                <GewisLdapLoginForm />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-6">
                <section aria-labelledby="local-login-title" className="flex flex-col gap-4">
                  <h2 className="text-base font-semibold" id="local-login-title">
                    {t('shell.login.local')}
                  </h2>
                  <LocalLoginForm submitVariant="secondary" />
                </section>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
