import {
  canOpenBackoffice,
  isBackofficeSession,
  useLogout,
  useMaintenance,
  useSession,
  type BackofficeAccessInput,
  type CanCheck,
  type HydrationStatus,
  type SessionStatus,
  type SessionUser,
} from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  SeasonalStage,
  Topbar,
} from '@sudosos/ui';
import { Outlet, useLocation } from '@tanstack/react-router';
import { PanelLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeAccessUnknownState,
  BackofficeHydratingState,
  BackofficeNoAccessState,
} from './AccessStates';
import { BackofficeBrandLink } from './BackofficeBrandLink';
import { BackofficeFooter } from './BackofficeFooter';
import { BackofficeMenu } from './BackofficeMenu';
import { BackofficeSidebar } from './BackofficeSidebar';
import type { BackofficeNavItem } from './navigation.pure';
import { useBackofficeNavItems } from './useBackofficeNavItems';

export type BackofficeShellView =
  | 'hidden'
  | 'no-access'
  | 'maintenance-blocked'
  | 'hydrating'
  | 'access-unknown'
  | 'ready';

export interface ResolveBackofficeShellViewInput {
  user: SessionUser | null;
  token: string | null;
  status: SessionStatus;
  hydrated: boolean;
  hydrationStatus: HydrationStatus;
  can: CanCheck;
  maintenanceBlocksSession: boolean;
}

export function resolveBackofficeShellView(
  input: ResolveBackofficeShellViewInput,
): BackofficeShellView {
  const validBackofficeSession = isBackofficeSession(input.user, input.token);
  if (!input.user || (input.status !== 'authenticated' && validBackofficeSession)) {
    return 'hidden';
  }
  if (!validBackofficeSession) {
    return 'no-access';
  }
  if (input.maintenanceBlocksSession) {
    return 'maintenance-blocked';
  }
  if (!input.hydrated) {
    return input.hydrationStatus === 'error' ? 'access-unknown' : 'hydrating';
  }
  if (!canOpenBackoffice({ user: input.user, token: input.token, can: input.can })) {
    return 'no-access';
  }
  return 'ready';
}

export interface BackofficeShellFrameProps {
  view: Exclude<BackofficeShellView, 'hidden'>;
  user: SessionUser;
  access: BackofficeAccessInput;
  navItems: readonly BackofficeNavItem[];
  currentPathname: string;
  maintenanceActive: boolean;
  onRetryHydration: () => void;
  onSignOut: () => void;
  children?: ReactNode;
}

export function BackofficeShellFrame({
  view,
  user,
  access,
  navItems,
  currentPathname,
  maintenanceActive,
  onRetryHydration,
  onSignOut,
  children,
}: BackofficeShellFrameProps) {
  const { t } = useTranslation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const showNavigation = view === 'ready';

  return (
    <div className="flex min-h-dvh flex-col lg:has-[[data-viewport-fit]]:h-dvh lg:has-[[data-viewport-fit]]:min-h-[45rem]">
      <Topbar
        brand={
          <div className="flex items-center gap-2">
            {showNavigation ? (
              <Dialog onOpenChange={setDrawerOpen} open={drawerOpen}>
                <DialogTrigger asChild>
                  <Button
                    aria-label={t('shell.nav.open')}
                    className="size-11 px-0 text-inherit hover:bg-white/10 lg:hidden"
                    variant="ghost"
                  >
                    <PanelLeft aria-hidden="true" className="size-5" />
                  </Button>
                </DialogTrigger>
                <DialogContent
                  bodyClassName="flex flex-col p-0"
                  closeLabel={t('shell.nav.close')}
                  layout="drawer"
                >
                  <DialogHeader className="border-b border-border px-4 py-3.5 pr-14">
                    <DialogTitle>{t('shell.nav.drawerTitle')}</DialogTitle>
                    <DialogDescription className="sr-only">
                      {t('shell.nav.drawerDescription')}
                    </DialogDescription>
                  </DialogHeader>
                  <BackofficeSidebar
                    access={access}
                    className="w-full flex-1 border-r-0"
                    currentPathname={currentPathname}
                    navItems={navItems}
                    onNavigate={() => setDrawerOpen(false)}
                  />
                </DialogContent>
              </Dialog>
            ) : null}
            <BackofficeBrandLink />
          </div>
        }
        className="shrink-0"
        containerClassName="max-w-none"
        utilities={<BackofficeMenu user={user} />}
      />

      {view === 'ready' && maintenanceActive ? (
        <MaintenanceNotice
          className="sticky top-14 z-30 shrink-0"
          containerClassName="max-w-none"
          layout="banner"
        />
      ) : null}

      {view === 'no-access' ? (
        <BackofficeNoAccessState onSignOut={onSignOut} />
      ) : view === 'maintenance-blocked' ? (
        <SeasonalStage>
          <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
            <MaintenanceNotice />
          </main>
        </SeasonalStage>
      ) : view === 'access-unknown' ? (
        <BackofficeAccessUnknownState onRetry={onRetryHydration} onSignOut={onSignOut} />
      ) : view === 'hydrating' ? (
        <BackofficeHydratingState />
      ) : (
        <div className="flex min-h-0 flex-1">
          <BackofficeSidebar
            access={access}
            className="hidden min-h-0 contain-size lg:flex"
            currentPathname={currentPathname}
            navItems={navItems}
          />
          <SeasonalStage>
            <main
              className="mx-auto flex min-h-0 min-w-0 w-full max-w-[90rem] flex-1 flex-col gap-6 px-4 py-6 lg:px-8"
              data-sudosos-page-main=""
            >
              {children ?? <Outlet />}
            </main>
          </SeasonalStage>
        </div>
      )}

      <BackofficeFooter className="shrink-0" />
    </div>
  );
}

export interface BackofficeLayoutProps {
  children?: ReactNode;
  navItems?: readonly BackofficeNavItem[];
}

export function BackofficeLayout({ children, navItems: propNavItems }: BackofficeLayoutProps) {
  const { user, token, status, hydrated, hydrationStatus, retryHydration, can } = useSession();
  const logout = useLogout();
  const maintenance = useMaintenance();
  const currentPathname = useLocation({ select: (location) => location.pathname });
  const discoveredNavItems = useBackofficeNavItems();
  const navItems = propNavItems ?? discoveredNavItems;

  const view = resolveBackofficeShellView({
    user,
    token,
    status,
    hydrated,
    hydrationStatus,
    can,
    maintenanceBlocksSession: maintenance.blocksSession,
  });

  if (view === 'hidden' || !user) return null;

  return (
    <BackofficeShellFrame
      access={{ user, token, can }}
      currentPathname={currentPathname}
      maintenanceActive={maintenance.active}
      navItems={navItems}
      onRetryHydration={retryHydration}
      onSignOut={logout}
      user={user}
      view={view}
    >
      {children}
    </BackofficeShellFrame>
  );
}
