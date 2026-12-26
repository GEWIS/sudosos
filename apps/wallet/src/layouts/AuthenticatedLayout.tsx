import { useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { BrandLockup, PageShell, Topbar } from '@sudosos/ui';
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
    // eslint-disable-next-line sudosos/no-raw-page-main -- Wrapped is a full-screen card deck with no topbar or footer
    return <main data-sudosos-page-main="">{children ?? <Outlet />}</main>;
  }
  return (
    <PageShell
      banner={
        maintenance.active && !maintenance.blocksSession ? (
          <MaintenanceNotice className="shrink-0" layout="banner" />
        ) : null
      }
      className="has-[[data-viewport-fit]]:min-h-[36rem] sm:has-[[data-viewport-fit]]:min-h-[40rem]"
      contentClassName="max-w-5xl gap-6 px-4 py-6 has-[[data-viewport-fit]]:min-h-0 has-[[data-viewport-fit=page]]:max-w-none has-[[data-viewport-fit=page]]:p-0 sm:px-6 sm:py-12"
      footer={<WalletFooter />}
      header={
        <Topbar
          brand={
            <BrandLockup asChild label={t('app.name')}>
              <Link to="/" />
            </BrandLockup>
          }
          utilities={<WalletMenu user={user} />}
        />
      }
      mainClassName="has-[[data-viewport-fit]]:overflow-visible"
      pageMain
    >
      {maintenance.blocksSession ? <MaintenanceNotice /> : (children ?? <Outlet />)}
    </PageShell>
  );
}
