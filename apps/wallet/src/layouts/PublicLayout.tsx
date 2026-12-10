import { useMaintenance } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { Outlet } from '@tanstack/react-router';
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

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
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
