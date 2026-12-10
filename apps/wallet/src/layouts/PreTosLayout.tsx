import { useLogout, useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { Button } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** Only `/tos`. Renders nothing that queries data a pre-ToS token may not read. */
export function PreTosLayout() {
  const { t } = useTranslation();
  const { user } = useSession();
  const maintenance = useMaintenance();
  const logout = useLogout();
  // Signed out, and the guard has not redirected yet: render no pre-ToS screen without a session.
  if (!user) return null;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-4 p-6">
      <div className="flex justify-end">
        <Button onClick={logout} size="sm" variant="ghost">
          {t('app.signOut')}
        </Button>
      </div>
      {maintenance.active ? <MaintenanceNotice /> : <Outlet />}
    </main>
  );
}
