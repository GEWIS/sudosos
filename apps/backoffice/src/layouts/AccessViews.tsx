import { Button, EmptyState } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export function WalletLink({ variant = 'primary' }: { variant?: 'primary' | 'outline' }) {
  const { t } = useTranslation();
  return (
    <Button asChild variant={variant}>
      <a href="/">{t('shell.goToWallet')}</a>
    </Button>
  );
}

export function NoAccessView() {
  const { t } = useTranslation();
  return (
    <EmptyState
      action={<WalletLink />}
      description={t('shell.noAccess.body')}
      role="region"
      aria-label={t('shell.noAccess.title')}
      title={t('shell.noAccess.title')}
    />
  );
}

export function NoAccessToPage() {
  const { t } = useTranslation();
  return (
    <EmptyState
      action={
        <Button asChild variant="outline">
          <Link to="/">{t('shell.home.link')}</Link>
        </Button>
      }
      aria-label={t('shell.noAccess.pageTitle')}
      role="region"
      title={t('shell.noAccess.pageTitle')}
    />
  );
}

export function AccessUnknownView({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      action={<Button onClick={onRetry}>{t('app.retry')}</Button>}
      aria-label={t('shell.accessUnknown.title')}
      description={t('shell.accessUnknown.body')}
      role="region"
      title={t('shell.accessUnknown.title')}
    />
  );
}

export function CheckingAccess() {
  const { t } = useTranslation();
  return (
    <p className="text-sm text-muted-foreground" role="status">
      {t('shell.checkingAccess')}
    </p>
  );
}
