import { useMaintenance } from '@sudosos/api';
import { PageShell } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BackofficeFooter } from './BackofficeFooter';

export function PublicLayout() {
  const { t } = useTranslation();
  const maintenance = useMaintenance();

  return (
    <PageShell
      contentClassName="max-w-md justify-center gap-4 px-4 py-6"
      footer={<BackofficeFooter />}
    >
      {maintenance.isPending ? (
        <p className="text-center text-sm text-muted-foreground" role="status">
          {t('app.loading')}
        </p>
      ) : (
        <Outlet />
      )}
    </PageShell>
  );
}
