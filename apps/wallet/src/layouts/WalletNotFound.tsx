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
      <div className="flex min-h-screen flex-col">
        <DocumentTitle name={t('app.notFound.title')} />
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6">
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
        </main>
        <WalletFooter />
      </div>
    );
  }

  if (status === 'pre-tos') {
    return (
      <div className="flex min-h-screen flex-col">
        <DocumentTitle name={t('app.notFound.title')} />
        <Topbar
          brand={<BrandLockup label={t('app.name')} />}
          utilities={<WalletMenu showProfile={false} user={user} />}
        />
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6">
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
        </main>
        <WalletFooter showTerms={false} />
      </div>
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
