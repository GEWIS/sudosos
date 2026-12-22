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
import en from './locales/en.json';
import nl from './locales/nl.json';

export const transactionsTransfersStoryI18n = createSudososI18n({
  en: { 'transactions-transfers': en },
  nl: { 'transactions-transfers': nl },
});

export function TransactionsTransfersStoryFrame({
  children,
  initialPath = '/transactions-transfers',
}: {
  children: ReactNode;
  initialPath?: string;
}) {
  const [router] = useState(() => {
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
  });

  return (
    <I18nextProvider i18n={transactionsTransfersStoryI18n}>
      <div className="mx-auto max-w-[90rem] p-6">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}
