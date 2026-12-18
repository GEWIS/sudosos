import { useMaintenance, useSession } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import { BrandLockup, Button, Topbar } from '@sudosos/ui';
import { Link, Outlet, useLocation } from '@tanstack/react-router';
import { WalletMinimal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { registeredSections } from '../sections';
import { AccessUnknownView, CheckingAccess, NoAccessToPage, NoAccessView } from './AccessViews';
import { BackofficeMenu } from './BackofficeMenu';
import { isBackofficeSession } from './route-access.pure';
import { SectionMenuButton, SectionSidebar } from './SectionNav';
import { backofficeAccess, sectionAt, visibleSections, type BackofficeAccess } from './sections.pure';

function Content({ access, sectionHidden }: { access: BackofficeAccess; sectionHidden: boolean }) {
  const { retryHydration } = useSession();
  switch (access) {
    case 'maintenance':
      return <MaintenanceNotice />;
    case 'checking':
      return <CheckingAccess />;
    case 'unknown':
      return <AccessUnknownView onRetry={retryHydration} />;
    case 'refused':
    case 'no-access':
      return <NoAccessView />;
    default:
      return sectionHidden ? <NoAccessToPage /> : <Outlet />;
  }
}

export function BackofficeLayout() {
  const { t } = useTranslation();
  const session = useSession();
  const maintenance = useMaintenance();
  const pathname = useLocation({ select: (location) => location.pathname });
  if (!session.user || session.status !== 'authenticated') return null;

  const sections = session.hydrated ? visibleSections(registeredSections, session) : [];
  const access = backofficeAccess({
    backofficeSession: isBackofficeSession(session.user, session.token),
    maintenanceBlocks: maintenance.blocksSession,
    maintenancePending: maintenance.isPending,
    hydrated: session.hydrated,
    hydrationFailed: session.hydrationFailed,
    registered: registeredSections.length,
    visible: sections.length,
  });
  const nav = access === 'granted' ? sections : [];
  const requested = sectionAt(pathname, registeredSections);
  const sectionHidden = requested !== undefined && !nav.includes(requested);

  return (
    <div className="flex min-h-screen flex-col">
      <Topbar
        brand={
          <BrandLockup asChild label={t('shell.brand')}>
            <Link to="/" />
          </BrandLockup>
        }
        utilities={
          <>
            {nav.length > 0 ? <SectionMenuButton sections={nav} /> : null}
            <Button asChild className="min-h-11 text-inherit hover:bg-white/10" size="sm" variant="ghost">
              <a href="/">
                <WalletMinimal aria-hidden="true" className="size-4" />
                <span className="sr-only sm:not-sr-only">{t('shell.goToWallet')}</span>
              </a>
            </Button>
            <BackofficeMenu user={session.user} />
          </>
        }
      />
      <div className="flex w-full flex-1">
        {nav.length > 0 ? <SectionSidebar sections={nav} /> : null}
        <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
          {maintenance.active && access !== 'maintenance' ? <MaintenanceNotice /> : null}
          <Content access={access} sectionHidden={sectionHidden} />
        </main>
      </div>
    </div>
  );
}
