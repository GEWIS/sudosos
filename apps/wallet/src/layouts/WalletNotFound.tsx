import { useSession } from '@sudosos/api';
import {
  BrandLockup,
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
import { AuthenticatedLayout } from './AuthenticatedLayout';
import { WalletFooter } from './WalletFooter';
import { WalletMenu } from './WalletMenu';

export function WalletNotFound() {
  const { t } = useTranslation();
  const { user, status } = useSession();

  if (status === 'anonymous' || !user) {
    return (
      <PageShell contentClassName="max-w-md justify-center px-4 py-6" footer={<WalletFooter />}>
        <DocumentTitle name={t('app.notFound.title')} />
        <Card>
          <CardHeader>
            <CardTitle level={1}>{t('app.notFound.title')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t('app.notFound.body')}</p>
            <Button asChild className="self-start">
              <Link to="/login">{t('app.notFound.signIn')}</Link>
            </Button>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  if (status === 'pre-tos') {
    return (
      <PageShell
        contentClassName="max-w-md justify-center px-4 py-6"
        footer={<WalletFooter showTerms={false} />}
        header={
          <Topbar
            brand={<BrandLockup label={t('app.name')} />}
            utilities={<WalletMenu showProfile={false} user={user} />}
          />
        }
      >
        <DocumentTitle name={t('app.notFound.title')} />
        <Card>
          <CardHeader>
            <CardTitle level={1}>{t('app.notFound.title')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{t('app.notFound.body')}</p>
            <Button asChild className="self-start">
              <Link to="/tos">{t('app.notFound.terms')}</Link>
            </Button>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  return (
    <AuthenticatedLayout>
      <div className="flex flex-col gap-6">
        <DocumentTitle name={t('app.notFound.title')} />
        <PageHeader title={t('app.notFound.title')} />
        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-6">
            <p className="text-sm text-muted-foreground">{t('app.notFound.body')}</p>
            <Button asChild>
              <Link to="/">{t('app.notFound.backToWallet')}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </AuthenticatedLayout>
  );
}
