import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type SessionUser,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { BackofficeShellFrame } from '../../layouts/BackofficeLayout';
import en from './locales/en.json';
import nl from './locales/nl.json';

const shellLocale = {
  shell: {
    title: 'Backoffice',
    goToWallet: 'Go to Wallet',
    nav: {
      label: 'Backoffice navigation',
      open: 'Open navigation',
      close: 'Close navigation',
      drawerTitle: 'Navigation',
      drawerDescription: 'Navigate between backoffice sections.',
      overview: 'Overview',
    },
  },
};

export const transactionsTransfersStoryI18n = createSudososI18n(authLocales, {
  en: { 'transactions-transfers': en, ...shellLocale },
  nl: { 'transactions-transfers': nl, ...shellLocale },
});

const SHELL_USER: SessionUser = {
  id: 1,
  type: 'LOCAL_ADMIN',
  firstName: 'Ada',
  lastName: 'Admin',
  email: 'ada@sudosos.nl',
};

const SHELL_ACCESS: BackofficeAccessInput = {
  user: SHELL_USER,
  token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ user: { id: 1 } }))}.sig`,
  can: () => true,
};

export function TransactionsTransfersShellStoryFrame({
  children,
  initialPath,
  maintenanceActive,
}: {
  children: ReactNode;
  initialPath: string;
  maintenanceActive: boolean;
}) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() =>
    createStoryRouter(
      <BackofficeShellFrame
        access={SHELL_ACCESS}
        currentPathname={initialPath}
        maintenanceActive={maintenanceActive}
        navItems={[]}
        onRetryHydration={() => {}}
        onSignOut={() => {}}
        user={SHELL_USER}
        view="ready"
      >
        {children}
      </BackofficeShellFrame>,
      initialPath,
    ),
  );
  return (
    <I18nextProvider i18n={transactionsTransfersStoryI18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

function createStoryRouter(children: ReactNode, initialPath: string) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const paths = [
    '/transactions-transfers',
    '/transactions-transfers/transactions/$transactionId',
    '/transactions-transfers/transfers/$transferId',
  ];
  const routes = paths.map((path) =>
    createRoute({
      getParentRoute: () => root,
      path,
      component: () => <>{children}</>,
    }),
  );
  return createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

export function TransactionsTransfersStoryFrame({
  children,
  initialPath = '/transactions-transfers',
}: {
  children: ReactNode;
  initialPath?: string;
}) {
  const [router] = useState(() => createStoryRouter(children, initialPath));

  return (
    <I18nextProvider i18n={transactionsTransfersStoryI18n}>
      <div className="mx-auto max-w-[90rem] p-6">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}
