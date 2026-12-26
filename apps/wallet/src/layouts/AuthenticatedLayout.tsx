import { useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { BrandLockup, Topbar } from '@sudosos/ui';
import { Link, Outlet, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WRAPPED_PATH } from '../components/wrapped/wrapped-access.pure';
import { WalletFooter } from './WalletFooter';
import { WalletMenu } from './WalletMenu';

export interface AuthenticatedLayoutProps {
  children?: ReactNode;
}

export function AuthenticatedLayout({ children }: AuthenticatedLayoutProps) {
  const { t } = useTranslation();
  const { user, status } = useSession();
  const maintenance = useMaintenance();
  const pathname = useLocation({ select: (location) => location.pathname });
  if (!user || status !== 'authenticated') return null;
  if (pathname === WRAPPED_PATH && !maintenance.blocksSession) {
    return <main data-sudosos-page-main="">{children ?? <Outlet />}</main>;
  }
  return (
    <div className="flex h-dvh flex-col has-[[data-viewport-fit]]:min-h-[36rem] sm:has-[[data-viewport-fit]]:min-h-[40rem]">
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
      <main
        className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto has-[[data-viewport-fit]]:overflow-visible"
        data-sudosos-page-main=""
      >
        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 has-[[data-viewport-fit]]:min-h-0 has-[[data-viewport-fit=page]]:max-w-none has-[[data-viewport-fit=page]]:p-0 sm:px-6 sm:py-12">
          {maintenance.blocksSession ? <MaintenanceNotice /> : (children ?? <Outlet />)}
        </div>
      </main>
      <WalletFooter />
    </div>
  );
}
