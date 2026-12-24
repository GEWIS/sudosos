import { createSudososQueryClient, SudososApiProvider, type AuditLogEntryResponse } from '@sudosos/api';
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

export const auditLogStoryI18n = createSudososI18n(authLocales, {
  en: { 'audit-log': en },
  nl: { 'audit-log': nl },
});

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

const PIET = { id: 8, firstName: 'Piet', lastName: 'Pietersen' };

export const PRICE_CHANGE: AuditLogEntryResponse = {
  id: 30,
  createdAt: '2025-03-20T13:30:00.000Z',
  actor: PIET,
  actorName: 'Piet Pietersen',
  action: 'product.update',
  entityType: 'Product',
  entityId: '12',
  changes: {
    revision: { before: 1, after: 2 },
    priceInclVat: { before: euros(100), after: euros(120) },
  },
};

export const SAMPLE_ENTRIES: readonly AuditLogEntryResponse[] = [
  PRICE_CHANGE,
  {
    id: 29,
    createdAt: '2025-03-19T08:00:00.000Z',
    actorName: 'GEWISDB sync',
    systemActor: 'GEWISDB_SYNC',
    action: 'user.update',
    entityType: 'User',
    entityId: '40',
    changes: { active: { before: true, after: false }, email: { changed: true } },
  },
  {
    id: 28,
    createdAt: '2025-03-18T15:45:00.000Z',
    actorName: 'Klaas-Willem van der Oosterwijk-Bruinsma',
    action: 'inactive_administrative_cost_report.create',
    entityType: 'InactiveAdministrativeCostReport',
    entityId: '3',
    changes: { reference: 'Inactivity 2025', count: 4, totalInclVat: euros(4000) },
  },
  {
    id: 27,
    createdAt: '2025-03-17T10:12:00.000Z',
    actor: { id: 90, firstName: 'Point of Sale', lastName: '' },
    actorName: 'Point of Sale',
    action: 'terminal_payment.start',
    entityType: 'TerminalPayment',
    entityId: '77',
    changes: { stripeTerminalId: 'tmr_bar' },
  },
  {
    id: 26,
    createdAt: '2025-03-16T10:12:00.000Z',
    actor: PIET,
    actorName: 'Piet Pietersen',
    action: 'role.add_permissions',
    entityType: 'Role',
    entityId: '4',
    changes: {
      permissions: [
        { entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'User', action: 'update', relation: 'own', attributes: ['email', 'nickname'] },
      ],
    },
  },
  {
    id: 25,
    createdAt: '2025-03-15T10:12:00.000Z',
    actor: PIET,
    actorName: 'Piet Pietersen',
    action: 'payment_request.cancel',
    entityType: 'PaymentRequest',
    entityId: '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f',
  },
];

export function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const paths = ['/audit-log', '/users/$userId', '/catalog/products/$productId'];
    return createRouter({
      routeTree: root.addChildren(
        paths.map((path) =>
          createRoute({ getParentRoute: () => root, path, component: () => children }),
        ),
      ),
      history: createMemoryHistory({ initialEntries: ['/audit-log'] }),
    });
  });
  return (
    <I18nextProvider i18n={auditLogStoryI18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}
