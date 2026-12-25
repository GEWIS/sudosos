import { useMaintenance } from '@sudosos/api';
import { SeasonalStage } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BackofficeFooter } from './BackofficeFooter';

export function PublicLayout() {
  const { t } = useTranslation();
  const maintenance = useMaintenance();

  return (
    <div className="flex min-h-screen flex-col">
      <SeasonalStage>
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-6">
          {maintenance.isPending ? (
            <p className="text-center text-sm text-muted-foreground" role="status">
              {t('app.loading')}
            </p>
          ) : (
            <Outlet />
          )}
        </main>
      </SeasonalStage>
      <BackofficeFooter />
    </div>
  );
}
