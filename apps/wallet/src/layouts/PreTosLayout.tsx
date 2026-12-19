import { useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { BrandLockup, Topbar } from '@sudosos/ui';
import { Link, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { WalletFooter } from './WalletFooter';
import { WalletMenu } from './WalletMenu';

export function PreTosLayout() {
  const { t } = useTranslation();
  const { user, status } = useSession();
  const maintenance = useMaintenance();
  if (!user || status !== 'pre-tos') return null;
  return (
    <div className="flex min-h-screen flex-col">
      <Topbar
        brand={
          <BrandLockup asChild label={t('app.name')}>
            <Link to="/" />
          </BrandLockup>
        }
        utilities={<WalletMenu showProfile={false} user={user} />}
      />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 p-6">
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
      <WalletFooter showTerms={false} />
    </div>
  );
}
