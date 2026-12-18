import { Button, EmptyState } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export function NotFoundView() {
  const { t } = useTranslation();
  return (
    <EmptyState
      action={
        <Button asChild variant="outline">
          <Link to="/">{t('shell.home.link')}</Link>
        </Button>
      }
      aria-label={t('shell.notFound.title')}
      description={t('shell.notFound.body')}
      role="region"
      title={t('shell.notFound.title')}
    />
  );
}
