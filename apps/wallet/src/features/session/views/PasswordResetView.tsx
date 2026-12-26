import { PasswordResetForm, PasswordResetRequestForm } from '@sudosos/auth';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DocumentTitle,
} from '@sudosos/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { createFeatureRouteApi } from '../../../route-trees';
import type { SessionRouter } from '../routes';

const passwordResetRoute = createFeatureRouteApi<SessionRouter>()('/public/passwordreset');

export function PasswordResetView() {
  const { t } = useTranslation();
  const router = useRouter();
  const link = passwordResetRoute.useLoaderData();
  const { credentials } = passwordResetRoute.useRouteContext();

  if (link?.token) {
    return (
      <Card>
        <DocumentTitle name={t('session.passwordReset.setTitle')} />
        <CardHeader>
          <CardTitle level={1}>{t('session.passwordReset.setTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <PasswordResetForm
            accountMail={link.accountMail}
            failureAction={
              <Button
                onClick={() => {
                  credentials.clearResetLink();
                  void router.invalidate();
                }}
                variant="outline"
              >
                {t('session.passwordReset.requestNew')}
              </Button>
            }
            key={`${link.accountMail}:${link.token}`}
            onReset={() => credentials.clearResetLink()}
            successAction={
              <Button asChild className="self-start" variant="link">
                <Link to="/login">{t('session.passwordReset.signIn')}</Link>
              </Button>
            }
            token={link.token}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <DocumentTitle name={t('session.passwordReset.requestTitle')} />
      <CardHeader>
        <CardTitle level={1}>{t('session.passwordReset.requestTitle')}</CardTitle>
        <CardDescription>{t('session.passwordReset.requestDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <PasswordResetRequestForm />
        <Button asChild className="self-start" variant="link">
          <Link to="/login">{t('session.login.back')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
