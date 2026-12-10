import { GewiswebSignInButton, LocalLoginForm } from '@sudosos/auth';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@sudosos/ui';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { readNextParam } from '../../../layouts/route-access.pure';

export function LoginView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const next = readNextParam(useLocation().searchStr);

  return (
    <Card>
      <CardHeader>
        <CardTitle level={1}>{t('session.login.title')}</CardTitle>
        <CardDescription>{t('session.login.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <GewiswebSignInButton navigate={(href) => void navigate({ href })} next={next} />
        <section aria-labelledby="local-login-title" className="flex flex-col gap-4">
          <h2 className="text-base font-semibold" id="local-login-title">
            {t('session.login.local')}
          </h2>
          <LocalLoginForm />
        </section>
        <div className="flex flex-col items-start gap-2">
          <Button asChild size="sm" variant="link">
            <Link to="/passwordreset">{t('session.login.forgotPassword')}</Link>
          </Button>
          <Button asChild size="sm" variant="link">
            <Link to="/terms">{t('session.login.terms')}</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
