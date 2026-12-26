import { useMaintenance } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { cn, PageShell } from '@sudosos/ui';
import { Outlet, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { WalletFooter } from './WalletFooter';

export function PublicLayout() {
  const { t } = useTranslation();
  const maintenance = useMaintenance();
  const showTerms = !maintenance.isPending && !maintenance.active;
  const isDocument = useLocation({ select: (location) => location.pathname === '/terms' });

  return (
    <PageShell
      className="relative overflow-hidden"
      contentClassName={cn('gap-4 p-6', isDocument ? 'max-w-2xl' : 'max-w-md justify-center')}
      footer={<WalletFooter className="relative z-10" showTerms={showTerms} />}
      mainClassName="relative z-10"
    >
      {maintenance.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t('app.loading')}
        </p>
      ) : maintenance.active ? (
        <MaintenanceNotice />
      ) : (
        <Outlet />
      )}
    </PageShell>
  );
}
