import { useMaintenance } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { cn, SeasonalStage } from '@sudosos/ui';
import { Outlet, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { WalletFooter } from './WalletFooter';

export function PublicLayout() {
  const { t } = useTranslation();
  const maintenance = useMaintenance();
  const showTerms = !maintenance.isPending && !maintenance.active;
  const isDocument = useLocation({ select: (location) => location.pathname === '/terms' });

  const page = (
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
  );

  return (
    <div className="relative flex min-h-screen flex-col overflow-clip">
      {isDocument ? page : <SeasonalStage>{page}</SeasonalStage>}
      <WalletFooter className="relative z-10" showTerms={showTerms} />
    </div>
  );
}
