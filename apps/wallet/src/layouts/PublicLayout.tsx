import { useMaintenance } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { cn } from '@sudosos/ui';
import { Outlet, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { WalletFooter } from './WalletFooter';

/**
 * Public and guest screens. During maintenance, wallet login and reset are disabled. Waits while
 * the initial `/ping` check is pending so cold visits do not flash forms or fire guaranteed 503s;
 * fails open if `/ping` errors so normal sign-in still works.
 */
export function PublicLayout() {
  const { t } = useTranslation();
  const maintenance = useMaintenance();
  const showTerms = !maintenance.isPending && !maintenance.active;
  // The terms are a long document: give them the reading column of the acceptance page.
  const isDocument = useLocation({ select: (location) => location.pathname === '/terms' });

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <main
        className={cn(
          'relative z-10 mx-auto flex w-full flex-1 flex-col gap-4 p-6',
          isDocument ? 'max-w-2xl' : 'max-w-md justify-center',
        )}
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
      </main>
      <WalletFooter className="relative z-10" showTerms={showTerms} />
    </div>
  );
}
