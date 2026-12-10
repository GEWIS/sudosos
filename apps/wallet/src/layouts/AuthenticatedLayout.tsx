import { useLogout, useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { BrandLockup, Button, Topbar } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { WalletFooter } from './WalletFooter';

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
      <Topbar
        brand={<BrandLockup label={t('app.name')} />}
        utilities={
          <>
            <span className="sr-only">{t('app.signedInAs', { name })}</span>
            <Button onClick={logout} className="min-h-11 text-inherit hover:bg-white/10" variant="ghost">
              {t('app.signOut')}
            </Button>
          </>
        }
      />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:py-12">
        {maintenance.active ? <MaintenanceNotice /> : null}
        {maintenance.blocksSession ? null : <Outlet />}
      </main>
      <WalletFooter />
    </div>
  );
}
