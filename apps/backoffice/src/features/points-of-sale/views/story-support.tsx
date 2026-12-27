import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type BaseTransactionResponse,
  type ContainerResponse,
  type PointOfSaleAssociateUsersResponse,
  type PointOfSaleWithContainersResponse,
  type ProductResponse,
  type RoleResponse,
  type SessionUser,
  type TransactionResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { ledgerLocales } from '@sudosos/ledger';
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
import { expect, spyOn, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';

const backofficeLocales = import.meta.glob<{ default: LocaleTree }>(
  './features/*/locales/*.json',
  { eager: true, base: '../../../' },
);

export const storyI18n = createSudososI18n(
  authLocales,
  ledgerLocales,
  collectFeatureLocales(backofficeLocales),
);

export const BAC = { id: 10, firstName: 'BAC', lastName: '' };
const BOARD = { id: 11, firstName: 'Board', lastName: '' };

export const CONTAINERS: ContainerResponse[] = [
  { id: 1, name: 'Beer and cider', revision: 4, public: false, owner: BAC },
  { id: 2, name: 'Snacks', revision: 1, public: true, owner: BOARD },
  { id: 3, name: 'Soft drinks', revision: 2, public: true, owner: BOARD },
];

export const ROLES: RoleResponse[] = [
  { id: 5, name: 'Bartender', systemDefault: false },
  { id: 6, name: 'Event volunteer', systemDefault: false },
];

export const POINT_OF_SALE: PointOfSaleWithContainersResponse = {
  id: 7,
  name: 'Borrel Bar',
  revision: 3,
  owner: BAC,
  user: { id: 70, firstName: 'Point of Sale', lastName: '' },
  useAuthentication: false,
  theme: 'grolsch-green',
  themeOverride: null,
  openingCategories: { beforeAlcoholTimeId: null, fromAlcoholTimeId: null },
  containerCount: 2,
  cashierRoles: [{ id: 5, name: 'Bartender', systemDefault: false }],
  containers: CONTAINERS.slice(0, 2).map((container) => ({ ...container, products: [] })),
};

function product(id: number, name: string, cents: number): ProductResponse {
  const price = { amount: cents, currency: 'EUR', precision: 2 };
  return {
    id,
    name,
    revision: 1,
    owner: BAC,
    category: { id: 1, name: 'Drinks' },
    priceInclVat: price,
    priceExclVat: price,
    vat: { id: 1, percentage: 21, hidden: false },
    image: null,
    alcoholPercentage: 5,
    featured: false,
    preferred: false,
    priceList: true,
  };
}

export const STOCKED_POINT_OF_SALE: PointOfSaleWithContainersResponse = {
  ...POINT_OF_SALE,
  containers: POINT_OF_SALE.containers.map((container) => ({
    ...container,
    products:
      container.id === 1 ? [product(31, 'Pilsner', 95), product(32, 'Apple cider', 180)] : [],
  })),
};

function person(id: number, firstName: string, lastName: string) {
  return {
    id,
    firstName,
    lastName,
    email: `${firstName.toLowerCase()}@example.test`,
  };
}

export const ASSOCIATES: PointOfSaleAssociateUsersResponse = {
  owner: person(10, 'BAC', ''),
  ownerMembers: [
    { ...person(21, 'Mila', 'Member'), index: 0 },
    { ...person(22, 'Otto', 'Organ'), index: 1 },
  ],
  cashiers: [person(23, 'Casper', 'Cashier')],
};

export const TRANSACTIONS: BaseTransactionResponse[] = [
  {
    id: 91,
    version: 1,
    createdAt: '2026-12-21T20:15:00.000Z',
    from: { id: 70, firstName: 'Point of Sale', lastName: '' },
    pointOfSale: { id: 7, name: 'Borrel Bar', revision: 3, useAuthentication: false },
    value: { amount: 480, currency: 'EUR', precision: 2 },
    paidByTerminal: true,
  },
  {
    id: 90,
    version: 1,
    createdAt: '2026-12-21T20:10:00.000Z',
    from: { id: 20, firstName: 'Bo', lastName: 'Buyer' },
    pointOfSale: { id: 7, name: 'Borrel Bar', revision: 3, useAuthentication: false },
    value: { amount: 250, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  },
];

const money = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

export const RECEIPT: TransactionResponse = {
  id: 90,
  version: 1,
  createdAt: '2026-12-21T20:10:00.000Z',
  from: { id: 20, firstName: 'Bo', lastName: 'Buyer' },
  createdBy: { id: 23, firstName: 'Casper', lastName: 'Cashier' },
  pointOfSale: { id: 7, name: 'Borrel Bar', revision: 3, useAuthentication: false },
  subTransactions: [
    {
      id: 1,
      to: BAC,
      container: CONTAINERS[0]!,
      totalPriceInclVat: money(190),
      subTransactionRows: [
        { id: 1, product: product(31, 'Pilsner', 95), amount: 2, totalPriceInclVat: money(190), invoiceId: null },
      ],
    },
    {
      id: 2,
      to: BOARD,
      container: CONTAINERS[1]!,
      totalPriceInclVat: money(60),
      subTransactionRows: [
        { id: 2, product: product(33, 'Crisps', 60), amount: 1, totalPriceInclVat: money(60), invoiceId: null },
      ],
    },
  ],
  totalPriceInclVat: money(250),
  paidByTerminal: false,
};

export function stubContainers(records: ContainerResponse[] = CONTAINERS, status = 200) {
  const stub = spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json(
      { _pagination: { take: 50, skip: 0, count: records.length }, records },
      { status },
    ),
  );
  return () => stub.mockRestore();
}

export async function openedDialog() {
  const dialog = await within(document.body).findByRole('dialog');
  await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  await expect(getComputedStyle(dialog).opacity).toBe('1');
  return within(dialog);
}

const PATHS = [
  '/points-of-sale',
  '/points-of-sale/$posId',
  '/catalog/containers/$containerId',
  '/catalog/products/$productId',
  '/users/$userId',
];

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

export function PosShellStoryFrame({
  children,
  maintenanceActive = false,
}: {
  children: ReactNode;
  maintenanceActive?: boolean;
}) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const content = (
      <BackofficeShellFrame
        access={SHELL_ACCESS}
        currentPathname="/points-of-sale"
        maintenanceActive={maintenanceActive}
        navItems={[]}
        onRetryHydration={() => {}}
        onSignOut={() => {}}
        user={SHELL_USER}
        view="ready"
      >
        {children}
      </BackofficeShellFrame>
    );
    const root = createRootRoute({ component: () => <Outlet /> });
    return createRouter({
      routeTree: root.addChildren(
        ['/', ...PATHS].map((path) =>
          createRoute({ getParentRoute: () => root, path, component: () => content }),
        ),
      ),
      history: createMemoryHistory({ initialEntries: ['/points-of-sale'] }),
    });
  });

  return (
    <I18nextProvider i18n={storyI18n}>
      <SudososApiProvider queryClient={queryClient}>
        <div className="min-h-dvh bg-background text-foreground">
          <RouterProvider router={router} />
        </div>
      </SudososApiProvider>
    </I18nextProvider>
  );
}

export function PosStoryFrame({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const component = () => <>{children}</>;
    return createRouter({
      routeTree: root.addChildren(
        PATHS.map((path) => createRoute({ getParentRoute: () => root, path, component })),
      ),
      history: createMemoryHistory({ initialEntries: ['/points-of-sale'] }),
    });
  });

  return (
    <I18nextProvider i18n={storyI18n}>
      <SudososApiProvider queryClient={queryClient}>
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
          <RouterProvider router={router} />
        </div>
      </SudososApiProvider>
    </I18nextProvider>
  );
}
