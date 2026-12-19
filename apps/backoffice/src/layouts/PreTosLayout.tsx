import { isBackofficeSession, useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { Topbar } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BackofficeBrandLink } from './BackofficeBrandLink';
import { BackofficeFooter } from './BackofficeFooter';
import { BackofficeMenu } from './BackofficeMenu';

export function PreTosLayout() {
  const { t } = useTranslation();
  const { user, token, status } = useSession();
  const maintenance = useMaintenance();

  if (!user || status !== 'pre-tos' || !isBackofficeSession(user, token)) return null;

  return (
    <div className="flex min-h-screen flex-col">
      <Topbar
        brand={<BackofficeBrandLink />}
        containerClassName="max-w-none"
        utilities={<BackofficeMenu showAppLinks={false} user={user} />}
      />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-6">
        {maintenance.isPending ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t('app.loading')}
          </p>
        ) : maintenance.active ? (
          <MaintenanceNotice />
        ) : (
          <Outlet />
        )}
      </main>
      <BackofficeFooter />
    </div>
  );
}
