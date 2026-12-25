import {
  createSudososQueryClient,
  SudososApiProvider,
  type BasePaymentRequestResponse,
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
import en from './locales/en.json';
import nl from './locales/nl.json';

const i18n = createSudososI18n(authLocales, {
  en: { 'payment-requests': en },
  nl: { 'payment-requests': nl },
});

export function sample(
  index: number,
  patch: Partial<BasePaymentRequestResponse> = {},
): BasePaymentRequestResponse {
  return {
    uuid: `3f2b8c1e-9a4d-4c2b-8f6e-00000000000${index}`,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
    for: { id: 10 + index, firstName: 'Anna', lastName: `Member ${index}`, active: true, deleted: false },
    createdBy: { id: 2, firstName: 'Ada', lastName: 'Treasurer' },
    amount: { amount: index * 1250, currency: 'EUR', precision: 2 },
    expiresAt: '2099-03-15T22:59:00.000Z',
    status: 'PENDING',
    ...patch,
  };
}

export function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const paths = ['/payment-requests', '/payment-requests/$uuid'];
    return createRouter({
      routeTree: root.addChildren(
        paths.map((path) =>
          createRoute({ getParentRoute: () => root, path, component: () => children }),
        ),
      ),
      history: createMemoryHistory({ initialEntries: ['/payment-requests'] }),
    });
  });
  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}
