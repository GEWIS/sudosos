import type { ApiKeyResponse, ApiKeyScopeOptionResponse } from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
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

const backofficeLocales = import.meta.glob<{ default: LocaleTree }>(
  './features/*/locales/*.json',
  { eager: true, base: '../../' },
);

export const apiKeysStoryI18n = createSudososI18n(
  authLocales,
  collectFeatureLocales(backofficeLocales),
);

export function ApiKeysStoryFrame({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const paths = ['/api-keys', '/users/$userId'];
    return createRouter({
      routeTree: root.addChildren(
        paths.map((path) =>
          createRoute({ getParentRoute: () => root, path, component: () => children }),
        ),
      ),
      history: createMemoryHistory({ initialEntries: ['/api-keys'] }),
    });
  });

  return (
    <I18nextProvider i18n={apiKeysStoryI18n}>
      <div className="mx-auto max-w-[90rem] p-6">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}

export const STORY_TODAY = '2026-12-26';

const ALL_FIELDS = ['*'];
const NAME_FIELDS = ['id', 'firstName', 'lastName'];
const SAM = { id: 7, firstName: 'Sam', lastName: 'Admin' };
const ANNA = { id: 31, firstName: 'Anna', lastName: 'de Vries' };

export const SCOPE_OPTIONS: readonly ApiKeyScopeOptionResponse[] = [
  { entity: 'Balance', action: 'get', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Banner', action: 'get', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Invoice', action: 'create', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Invoice', action: 'delete', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Invoice', action: 'get', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Invoice', action: 'update', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Task', action: 'retry', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'Transfer', action: 'get', attributes: ALL_FIELDS, optionalAttributes: [] },
  { entity: 'User', action: 'get', attributes: NAME_FIELDS, optionalAttributes: ['email'] },
  { entity: 'WriteOff', action: 'create', attributes: ALL_FIELDS, optionalAttributes: [] },
];

export const NARROWCASTING: ApiKeyResponse = {
  id: 91,
  name: 'Narrowcasting',
  prefix: 'sudosos_a1B2c3',
  createdBy: ANNA,
  createdAt: '2026-02-03T10:00:00.000Z',
  active: true,
  expiresOn: null,
  expired: false,
  lastUsedAt: '2026-12-25T18:04:00.000Z',
  revision: 1,
  scopes: [{ entity: 'Banner', action: 'get', attributes: ALL_FIELDS }],
};

export const REPORTING: ApiKeyResponse = {
  id: 92,
  name: 'Reporting',
  prefix: 'sudosos_Zx9Yw8',
  createdBy: SAM,
  createdAt: '2026-06-01T10:00:00.000Z',
  active: true,
  expiresOn: '2027-06-01',
  expired: false,
  lastUsedAt: null,
  revision: 4,
  scopes: [
    { entity: 'Invoice', action: 'get', attributes: ALL_FIELDS },
    { entity: 'Balance', action: 'get', attributes: ALL_FIELDS },
    { entity: 'Transfer', action: 'get', attributes: ALL_FIELDS },
    { entity: 'User', action: 'get', attributes: [...NAME_FIELDS, 'email'] },
  ],
};

export const WEBSHOP: ApiKeyResponse = {
  ...REPORTING,
  id: 93,
  name: 'Webshop sync',
  prefix: 'sudosos_Qq7Rr6',
  expiresOn: '2027-01-05',
  scopes: [{ entity: 'Invoice', action: 'create', attributes: ALL_FIELDS }],
};

export const OLD_EXPORT: ApiKeyResponse = {
  ...REPORTING,
  id: 94,
  name: 'Old export',
  prefix: 'sudosos_Mm5Nn4',
  expiresOn: '2026-12-25',
  expired: true,
  lastUsedAt: '2026-12-25T09:30:00.000Z',
};

export const ACTIVE_KEYS: readonly ApiKeyResponse[] = [NARROWCASTING, REPORTING, WEBSHOP];
export const ALL_KEYS: readonly ApiKeyResponse[] = [NARROWCASTING, OLD_EXPORT, REPORTING, WEBSHOP];

export const STORY_SECRET = 'sudosos_a1B2c3dE4fG5hI6jK7lM8nO9pQ0rS1tU2vW3xY4zA5b';
