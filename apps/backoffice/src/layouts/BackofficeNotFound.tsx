import { isBackofficeSession, useSession } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DocumentTitle,
  PageHeader,
  PageShell,
  Topbar,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BackofficeBrandLink } from './BackofficeBrandLink';
import { BackofficeFooter } from './BackofficeFooter';
import { BackofficeLayout } from './BackofficeLayout';
import { BackofficeMenu } from './BackofficeMenu';

export function BackofficeNotFound() {
  const { t } = useTranslation();
  const { user, token, status } = useSession();

  if (status === 'anonymous' || !user) {
    return (
      <PageShell
        contentClassName="max-w-md justify-center px-4 py-6"
        footer={<BackofficeFooter />}
      >
        <DocumentTitle name={t('shell.notFound.title')} />
        <Card>
          <CardHeader>
            <CardTitle level={1}>{t('shell.notFound.title')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t('shell.notFound.body')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild>
                <Link to="/login">{t('shell.notFound.signIn')}</Link>
              </Button>
              <Button asChild variant="outline">
                <a href="/">{t('shell.goToWallet')}</a>
              </Button>
            </div>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  if (status === 'pre-tos' && isBackofficeSession(user, token)) {
    return (
      <PageShell
        contentClassName="max-w-md justify-center px-4 py-6"
        footer={<BackofficeFooter />}
        header={
          <Topbar
            brand={<BackofficeBrandLink />}
            containerClassName="max-w-none"
            utilities={<BackofficeMenu showAppLinks={false} user={user} />}
          />
        }
      >
        <DocumentTitle name={t('shell.notFound.title')} />
        <Card>
          <CardHeader>
            <CardTitle level={1}>{t('shell.notFound.title')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t('shell.notFound.body')}</p>
            <Button asChild>
              <Link to="/tos">{t('shell.tos.title')}</Link>
            </Button>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  return (
    <BackofficeLayout>
      <BackofficeNotFoundContent />
    </BackofficeLayout>
  );
}

export function BackofficeNotFoundContent() {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-6">
      <DocumentTitle name={t('shell.notFound.title')} />
      <PageHeader title={t('shell.notFound.title')} />
      <Card>
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <p className="text-sm text-muted-foreground">{t('shell.notFound.body')}</p>
          <Button asChild>
            <Link to="/">{t('shell.notFound.backToOverview')}</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
