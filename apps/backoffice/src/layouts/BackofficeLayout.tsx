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
  PageShell,
  Topbar,
} from '@sudosos/ui';
import { Outlet, useLocation } from '@tanstack/react-router';
import { PanelLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeAccessUnknownState,
  BackofficeHydratingSidebar,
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

  const contentClassName =
    view === 'no-access' || view === 'access-unknown'
      ? 'max-w-md justify-center px-4 py-6'
      : view === 'maintenance-blocked'
        ? 'max-w-5xl gap-6 px-4 py-6 sm:px-6'
        : view === 'hydrating'
          ? 'max-w-[90rem] gap-6 px-4 py-6 lg:px-8'
          : 'max-w-[90rem] gap-6 px-4 py-6 has-[[data-viewport-fit=always]]:min-h-0 lg:has-[[data-viewport-fit]]:min-h-0 lg:px-8';

  const sidebar =
    view === 'hydrating' ? (
      <BackofficeHydratingSidebar />
    ) : view === 'ready' ? (
      <BackofficeSidebar
        access={access}
        className="hidden min-h-0 contain-size lg:flex"
        currentPathname={currentPathname}
        navItems={navItems}
      />
    ) : null;

  return (
    <PageShell
      banner={
        view === 'ready' && maintenanceActive ? (
          <MaintenanceNotice className="shrink-0" containerClassName="max-w-none" layout="banner" />
        ) : null
      }
      className="has-[[data-viewport-fit=always]]:min-h-[36rem] lg:has-[[data-viewport-fit='']]:min-h-[45rem]"
      contentClassName={contentClassName}
      footer={<BackofficeFooter />}
      header={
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
          containerClassName="max-w-none"
          utilities={<BackofficeMenu user={user} />}
        />
      }
      mainClassName={
        view === 'ready'
          ? 'has-[[data-viewport-fit=always]]:overflow-visible lg:has-[[data-viewport-fit]]:overflow-visible'
          : undefined
      }
      pageMain={view === 'ready'}
      sidebar={sidebar}
    >
      {view === 'no-access' ? (
        <BackofficeNoAccessState onSignOut={onSignOut} />
      ) : view === 'maintenance-blocked' ? (
        <MaintenanceNotice />
      ) : view === 'access-unknown' ? (
        <BackofficeAccessUnknownState onRetry={onRetryHydration} onSignOut={onSignOut} />
      ) : view === 'hydrating' ? (
        <BackofficeHydratingState />
      ) : (
        (children ?? <Outlet />)
      )}
    </PageShell>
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
