import { useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { BrandLockup, Topbar } from '@sudosos/ui';
import { Link, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { WalletFooter } from './WalletFooter';
import { WalletMenu } from './WalletMenu';

export function AuthenticatedLayout() {
  const { t } = useTranslation();
  const { user, status } = useSession();
  const maintenance = useMaintenance();
  if (!user || status !== 'authenticated') return null;
  return (
    <div className="flex min-h-screen flex-col">
      <Topbar
        brand={
          <BrandLockup asChild label={t('app.name')}>
            <Link to="/" />
          </BrandLockup>
        }
        utilities={<WalletMenu user={user} />}
      />
      {maintenance.active && !maintenance.blocksSession ? (
        <MaintenanceNotice className="sticky top-14 z-30" layout="banner" />
      ) : null}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-12">
        {maintenance.blocksSession ? <MaintenanceNotice /> : <Outlet />}
      </main>
      <WalletFooter />
    </div>
  );
}
