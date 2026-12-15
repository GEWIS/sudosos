import { useLogout, useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { Button } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** Signed-in shell. `active: false` users get the same shell (they may sign in). */
export function AuthenticatedLayout() {
  const { t } = useTranslation();
  const { user, status } = useSession();
  const maintenance = useMaintenance();
  const logout = useLogout();
  // Signed out or switched to pre-ToS before the guard redirects: render no authenticated screen.
  if (!user || status !== 'authenticated') return null;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-4 bg-navbar px-6 py-3 text-primary-foreground">
        <span className="text-lg font-semibold">{t('app.name')}</span>
        <div className="flex items-center gap-3">
          <span className="text-sm">{t('app.signedInAs', { name })}</span>
          <Button onClick={logout} size="sm" variant="secondary">
            {t('app.signOut')}
          </Button>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
        {maintenance.active ? <MaintenanceNotice /> : null}
        {maintenance.blocksSession ? null : <Outlet />}
      </main>
    </div>
  );
}
