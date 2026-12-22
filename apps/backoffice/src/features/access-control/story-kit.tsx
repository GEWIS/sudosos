import type {
  PermissionVocabularyResponse,
  RoleResponse,
  RoleWithPermissionsResponse,
  UserResponse,
} from '@sudosos/api';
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

export const accessControlStoryI18n = createSudososI18n(
  authLocales,
  collectFeatureLocales(backofficeLocales),
);

export function AccessControlStoryFrame({
  children,
  initialPath = '/access-control',
}: {
  children: ReactNode;
  initialPath?: string;
}) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const paths = ['/', '/access-control', '/access-control/roles/$roleId', '/users/$userId'];
    const routes = paths.map((path) =>
      createRoute({ getParentRoute: () => root, path, component: () => children }),
    );
    return createRouter({
      routeTree: root.addChildren(routes),
      history: createMemoryHistory({ initialEntries: [initialPath] }),
    });
  });

  return (
    <I18nextProvider i18n={accessControlStoryI18n}>
      <div className="mx-auto max-w-[90rem] p-6">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}

export const SYSTEM_ROLES: readonly RoleResponse[] = [
  {
    id: 1,
    name: 'User',
    systemDefault: true,
    userTypes: ['MEMBER', 'ORGAN', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE'],
  },
  { id: 2, name: 'Local User', systemDefault: true, userTypes: ['LOCAL_USER'] },
  {
    id: 3,
    name: 'Buyer',
    systemDefault: true,
    userTypes: ['MEMBER', 'LOCAL_USER', 'INVOICE'],
  },
  { id: 4, name: 'Invoice', systemDefault: true, userTypes: ['INVOICE'] },
  {
    id: 5,
    name: 'Authorized Buyer',
    systemDefault: true,
    userTypes: ['LOCAL_USER', 'MEMBER'],
  },
  { id: 6, name: 'Point of Sale', systemDefault: true, userTypes: ['POINT_OF_SALE'] },
  { id: 7, name: 'Super admin', systemDefault: true, userTypes: ['LOCAL_ADMIN'] },
  { id: 8, name: 'Seller', systemDefault: true, userTypes: [] },
];

export const CUSTOM_ROLES: readonly RoleResponse[] = [
  { id: 21, name: 'Bar committee', systemDefault: false, userTypes: [] },
  { id: 22, name: 'Treasurer', systemDefault: false, userTypes: [] },
];

export const ALL_ROLES: readonly RoleResponse[] = [...SYSTEM_ROLES, ...CUSTOM_ROLES];

export const RBAC_VOCABULARY: PermissionVocabularyResponse[] = [
  { entity: 'AuditLog', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Container', action: 'get', relations: ['own', 'organ', 'public', 'all'], attributes: [] },
  { entity: 'Invoice', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Invoice', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'Invoice', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'Permission', action: 'create', relations: ['all'], attributes: [] },
  {
    entity: 'User',
    action: 'get',
    relations: ['own', 'organ', 'all'],
    attributes: ['email', 'firstName', 'id', 'lastName', 'settings'],
  },
];

export const POINT_OF_SALE_ROLE: RoleWithPermissionsResponse = {
  id: 6,
  name: 'Point of Sale',
  systemDefault: true,
  userTypes: ['POINT_OF_SALE'],
  permissions: [
    {
      entity: 'User',
      actions: [
        {
          action: 'get',
          relations: [{ relation: 'all', attributes: ['id', 'firstName', 'lastName', 'nickname'] }],
        },
        { action: 'authenticate', relations: [{ relation: 'organ', attributes: ['pointOfSale'] }] },
      ],
    },
    {
      entity: 'Transaction',
      actions: [{ action: 'create', relations: [{ relation: 'own', attributes: ['*'] }] }],
    },
    {
      entity: 'PointOfSale',
      actions: [{ action: 'get', relations: [{ relation: 'own', attributes: ['*'] }] }],
    },
  ],
};

export const TREASURER_ROLE: RoleWithPermissionsResponse = {
  id: 22,
  name: 'Treasurer',
  systemDefault: false,
  userTypes: [],
  permissions: [
    {
      entity: 'Invoice',
      actions: [
        { action: 'get', relations: [{ relation: 'all', attributes: ['*'] }] },
        { action: 'create', relations: [{ relation: 'all', attributes: ['*'] }] },
      ],
    },
    {
      entity: 'Balance',
      actions: [{ action: 'get', relations: [{ relation: 'all', attributes: ['amount', 'fine'] }] }],
    },
    {
      entity: 'PayoutRequest',
      actions: [{ action: 'review', relations: [{ relation: 'external', attributes: ['*'] }] }],
    },
  ],
};

export const EMPTY_CUSTOM_ROLE: RoleWithPermissionsResponse = {
  id: 21,
  name: 'Bar committee',
  systemDefault: false,
  userTypes: [],
  permissions: [],
};

export const LDAP_ROLE: RoleWithPermissionsResponse = {
  id: 23,
  name: 'Network admins',
  systemDefault: false,
  userTypes: [],
  ldapGroup: 'Network admins',
  permissions: [],
};

export const ADMINS_ROLE: RoleWithPermissionsResponse = {
  id: 24,
  name: 'Admins',
  systemDefault: false,
  userTypes: [],
  permissions: [
    {
      entity: 'Role',
      actions: [
        { action: 'get', relations: [{ relation: 'all', attributes: ['*'] }] },
        { action: 'update', relations: [{ relation: 'all', attributes: ['*'] }] },
      ],
    },
    {
      entity: 'Roles',
      actions: [
        { action: 'create', relations: [{ relation: 'all', attributes: ['*'] }] },
        { action: 'delete', relations: [{ relation: 'all', attributes: ['*'] }] },
      ],
    },
  ],
};

export const ANNA: UserResponse = {
  id: 31,
  firstName: 'Anna',
  lastName: 'de Vries',
  type: 'MEMBER',
  memberId: 7001,
  active: true,
  deleted: false,
  canGoIntoDebt: true,
};

export const BRAM: UserResponse = {
  id: 32,
  firstName: 'Bram',
  lastName: 'Jansen',
  nickname: 'Brammetje',
  type: 'MEMBER',
  memberId: 7002,
  active: false,
  deleted: false,
  canGoIntoDebt: true,
};

export const KIOSK_ACCOUNT: UserResponse = {
  id: 40,
  firstName: 'Kiosk',
  lastName: 'Integration',
  type: 'INTEGRATION',
  active: true,
  deleted: false,
  canGoIntoDebt: false,
};
