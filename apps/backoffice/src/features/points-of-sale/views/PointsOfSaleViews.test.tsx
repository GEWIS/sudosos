// @vitest-environment happy-dom
import {
  ApiError,
  type BaseTransactionResponse,
  type PointOfSaleWithContainersResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const api = vi.hoisted(() => ({
  useSession: vi.fn(),
  usePointsOfSaleList: vi.fn(),
  useCatalogOrgans: vi.fn(),
  useRoles: vi.fn(),
  usePointOfSale: vi.fn(),
  usePointOfSaleAssociates: vi.fn(),
  usePointOfSaleTransaction: vi.fn(),
  usePointOfSaleTransactions: vi.fn(),
  useAttachableContainers: vi.fn(),
  useCreatePointOfSale: vi.fn(),
  useUpdatePointOfSale: vi.fn(),
  useDeletePointOfSale: vi.fn(),
  useUnpairPointOfSale: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sudosos/api')>()),
  ...api,
}));

import { PointOfSaleDetailView } from './PointOfSaleDetailView';
import { PointsOfSaleView } from './PointsOfSaleView';

const i18n = createSudososI18n({
  en: { 'points-of-sale': en },
  nl: { 'points-of-sale': nl },
});

const BAC = {
  id: 10,
  firstName: 'BAC',
  lastName: '',
  type: 'ORGAN',
  active: true,
  deleted: false,
  canGoIntoDebt: false,
};

const POS: PointOfSaleWithContainersResponse = {
  id: 7,
  name: 'Borrel Bar',
  revision: 3,
  owner: BAC,
  user: { id: 70, firstName: 'Point of Sale', lastName: '' },
  useAuthentication: false,
  theme: null,
  themeOverride: null,
  openingCategories: { beforeAlcoholTimeId: null, fromAlcoholTimeId: null },
  containerCount: 1,
  cashierRoles: [{ id: 5, name: 'Bartender', systemDefault: false }],
  containers: [{ id: 1, name: 'Drinks', revision: 1, public: false, owner: BAC, products: [] }],
};

const ROLES = [
  { id: 5, name: 'Bartender', systemDefault: false },
  { id: 6, name: 'Super admin', systemDefault: true },
];

const TRANSACTION: BaseTransactionResponse = {
  id: 90,
  version: 1,
  createdAt: '2026-12-21T12:00:00.000Z',
  from: { id: 20, firstName: 'Bo', lastName: 'Buyer' },
  pointOfSale: { id: 7, name: 'Borrel Bar', revision: 3, useAuthentication: false },
  value: { amount: 250, currency: 'EUR', precision: 2 },
  paidByTerminal: false,
};

function loaded(data: unknown) {
  return { data, error: null, isError: false, isSuccess: true, refetch: vi.fn() };
}

function failed(status: number) {
  const error = Object.assign(Object.create(ApiError.prototype) as ApiError, { status });
  return { data: undefined, error, isError: true, isSuccess: false, refetch: vi.fn() };
}

function page(records: unknown[], count = records.length) {
  return loaded({ _pagination: { take: 20, skip: 0, count }, records });
}

function signInWith(...denied: string[]) {
  api.useSession.mockReturnValue({
    user: { id: 1 },
    organs: [],
    can: (action: string, _relation: string, entity: string) =>
      !denied.includes(`${action}:${entity}`),
  });
}

describe('points of sale views', () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = vi.fn();
  const update = vi.fn();
  const remove = vi.fn();
  const unpair = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    signInWith();
    api.usePointsOfSaleList.mockReturnValue(page([POS], 45));
    api.useCatalogOrgans.mockReturnValue(loaded([BAC]));
    api.useRoles.mockReturnValue(loaded(ROLES));
    api.usePointOfSale.mockReturnValue(loaded(POS));
    api.usePointOfSaleAssociates.mockReturnValue(
      loaded({ owner: BAC, ownerMembers: [], cashiers: [] }),
    );
    api.usePointOfSaleTransactions.mockReturnValue(page([TRANSACTION], 45));
    api.usePointOfSaleTransaction.mockReturnValue(loaded('notFound'));
    api.useAttachableContainers.mockReturnValue({
      containers: [{ id: 2, name: 'Snacks', revision: 1, public: true, owner: BAC }],
      isError: false,
      isSuccess: true,
      hasMore: false,
      refetch: vi.fn(),
    });
    create.mockResolvedValue({ id: 8 });
    update.mockResolvedValue(POS);
    remove.mockResolvedValue(undefined);
    unpair.mockResolvedValue(undefined);
    api.useUnpairPointOfSale.mockReturnValue({ isPending: false, mutateAsync: unpair });
    api.useCreatePointOfSale.mockReturnValue({ isPending: false, mutateAsync: create });
    api.useUpdatePointOfSale.mockReturnValue({ isPending: false, mutateAsync: update });
    api.useDeletePointOfSale.mockReturnValue({ isPending: false, mutateAsync: remove });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function open(path: string) {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const router = createRouter({
      routeTree: rootRoute.addChildren([
        createRoute({
          getParentRoute: () => rootRoute,
          path: '/points-of-sale',
          component: PointsOfSaleView,
        }),
        createRoute({
          getParentRoute: () => rootRoute,
          path: '/points-of-sale/$posId',
          component: PointOfSaleDetailView,
        }),
        createRoute({ getParentRoute: () => rootRoute, path: '/users/$userId' }),
        createRoute({
          getParentRoute: () => rootRoute,
          path: '/catalog/containers/$containerId',
        }),
        createRoute({ getParentRoute: () => rootRoute, path: '/catalog/products/$productId' }),
      ]),
      history: createMemoryHistory({ initialEntries: [path] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>,
      );
      await router.load();
    });
    return router;
  }

  function button(name: string): HTMLButtonElement {
    const match = [...document.querySelectorAll('button')].filter(
      (entry) => entry.textContent?.trim() === name || entry.getAttribute('aria-label') === name,
    );
    expect(match.length, `button "${name}"`).toBeGreaterThan(0);
    return match.at(-1)!;
  }

  async function click(target: HTMLElement) {
    await act(async () => target.click());
  }

  async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        value,
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  function field(name: string): HTMLInputElement {
    const label = [...document.querySelectorAll('label')].find(
      (entry) => entry.textContent === name,
    );
    return document.getElementById(label?.htmlFor ?? '') as HTMLInputElement;
  }

  it('passes the URL filters to the server and resets the page when they change', async () => {
    const router = await open('/points-of-sale?q=bar&mode=cashier&page=2');
    const navigateSpy = vi.spyOn(router, 'navigate');
    expect(api.usePointsOfSaleList).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      name: 'bar',
      ownerId: undefined,
      useAuthentication: false,
    });
    await click(button('Next'));
    expect(router.state.location.search).toMatchObject({ page: '3' });
    expect(navigateSpy).toHaveBeenLastCalledWith(expect.objectContaining({ resetScroll: false }));
    await type(field('Search'), 'kiosk');
    expect(router.state.location.search).toEqual({ q: 'kiosk', mode: 'cashier' });
    expect(navigateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ replace: true, resetScroll: false }),
    );
    await click(button('Clear filters'));
    expect(router.state.location.search).toEqual({});
    expect(navigateSpy).toHaveBeenLastCalledWith(expect.objectContaining({ resetScroll: false }));
  });

  it('opens a till when its row is clicked', async () => {
    const router = await open('/points-of-sale');
    await click(container.querySelector('tbody tr td:last-child') as HTMLElement);
    expect(router.state.location.pathname).toBe('/points-of-sale/7');
  });

  it('asks for neither organs nor roles without the permission to list them', async () => {
    signInWith('get:User', 'get:Role', 'get:Roles', 'create:PointOfSale');
    await open('/points-of-sale');
    expect(api.useCatalogOrgans).toHaveBeenLastCalledWith(false);
    expect(api.useRoles).toHaveBeenLastCalledWith({ enabled: false });
    expect(container.textContent).not.toContain('New point of sale');
    expect(container.textContent).not.toContain('All owners');
  });

  it('creates a till for the only organ and opens it', async () => {
    const router = await open('/points-of-sale');
    expect(api.useRoles).toHaveBeenLastCalledWith({ enabled: false });
    await click(button('New point of sale'));
    expect(api.useRoles).toHaveBeenLastCalledWith({ enabled: true });
    expect(document.body.textContent).not.toContain('Super admin');
    await type(field('Name'), ' Kiosk ');
    await click(button('Snacks'));
    await click(field('Bartender'));
    await click(button('Create'));
    expect(create).toHaveBeenCalledWith({
      body: {
        ownerId: 10,
        name: 'Kiosk',
        useAuthentication: false,
        containers: [2],
        cashierRoleIds: [5],
      },
    });
    expect(router.state.location.pathname).toBe('/points-of-sale/8');
  });

  it('keeps the dialog open when creating fails', async () => {
    create.mockRejectedValue(new Error('offline'));
    const router = await open('/points-of-sale');
    await click(button('New point of sale'));
    await type(field('Name'), 'Kiosk');
    await click(button('Create'));
    expect(create).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/points-of-sale');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('shows a missing, forbidden or malformed till as not found', async () => {
    for (const status of [403, 404]) {
      api.usePointOfSale.mockReturnValue(failed(status));
      await open('/points-of-sale/7');
      expect(container.textContent).toContain('Point of sale not found');
    }
    await open('/points-of-sale/abc');
    expect(api.usePointOfSale).toHaveBeenLastCalledWith(0, false);
    expect(container.textContent).toContain('Point of sale not found');
  });

  it('stops editing a cached till once a refresh says it is gone or forbidden', async () => {
    for (const status of [403, 404]) {
      api.usePointOfSale.mockReturnValue({ ...failed(status), data: POS });
      await open('/points-of-sale/7');
      expect(container.textContent).toContain('Point of sale not found');
      expect(container.textContent).not.toContain('Save changes');
    }
  });

  it('leads back from a page past the end of the list', async () => {
    api.usePointsOfSaleList.mockReturnValue(page([], 45));
    const router = await open('/points-of-sale?page=9');
    expect(button('Next').disabled).toBe(true);
    expect(button('Previous').disabled).toBe(false);
    await click(button('Previous'));
    expect(router.state.location.search).toMatchObject({ page: '3' });
  });

  it('offers a retry when the till cannot be loaded', async () => {
    const query = failed(500);
    api.usePointOfSale.mockReturnValue(query);
    await open('/points-of-sale/7');
    await click(button('Try again'));
    expect(query.refetch).toHaveBeenCalledTimes(1);
  });

  it('saves only what changed and keeps the edit through a background refresh', async () => {
    await open('/points-of-sale/7');
    expect(button('Save changes').disabled).toBe(true);
    await type(field('Name'), 'Terrace');
    api.usePointOfSale.mockReturnValue(loaded({ ...POS, revision: 4 }));
    await click(button('Remove Drinks'));
    expect(field('Name').value).toBe('Terrace');
    await click(button('Save changes'));
    expect(update).toHaveBeenCalledWith({
      path: { id: 7 },
      body: { revision: 3, name: 'Terrace', useAuthentication: false, containers: [] },
    });
    expect(container.textContent).toContain('Point of sale saved.');
  });

  it('expands a container without losing the edit and links to its products', async () => {
    const price = { amount: 250, currency: 'EUR', precision: 2 };
    const product = { id: 31, name: 'Pilsner', priceInclVat: price };
    api.usePointOfSale.mockReturnValue(
      loaded({ ...POS, containers: [{ ...POS.containers[0], products: [product] }] }),
    );
    const router = await open('/points-of-sale/7');
    await type(field('Name'), 'Terrace');
    const toggle = container.querySelector<HTMLElement>('[aria-expanded="false"]')!;
    await click(toggle);
    expect(String(router.state.location.search.open)).toBe('1');
    expect(field('Name').value).toBe('Terrace');
    const link = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Pilsner');
    expect(link?.getAttribute('href')).toBe('/catalog/products/31');
    await click(toggle);
    expect(router.state.location.search).toEqual({});
  });

  it('refuses an empty name before asking the server', async () => {
    await open('/points-of-sale/7');
    await type(field('Name'), '  ');
    await click(button('Save changes'));
    expect(update).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Enter a name.');
  });

  it('keeps the edit and explains a rejected save', async () => {
    update.mockRejectedValue(failed(400).error);
    await open('/points-of-sale/7');
    await type(field('Name'), 'Terrace');
    await click(button('Save changes'));
    expect(container.textContent).toContain('The server did not accept these settings.');
    expect(field('Name').value).toBe('Terrace');
  });

  it('returns to the list after a delete and stays when it fails', async () => {
    remove.mockRejectedValueOnce(failed(403).error);
    const router = await open('/points-of-sale/7');
    await click(button('Delete point of sale'));
    await click(button('Delete'));
    expect(container.textContent).toContain('You do not have permission to do this.');
    await click(button('Delete point of sale'));
    await click(button('Delete'));
    expect(remove).toHaveBeenLastCalledWith({ path: { id: 7 } });
    expect(router.state.location.pathname).toBe('/points-of-sale');
  });

  it('unpairs all devices only after confirmation and keeps the unsaved edit', async () => {
    const router = await open('/points-of-sale/7');
    await type(field('Name'), 'Terrace');
    await click(button('Unpair all devices'));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Unpair all devices from Borrel Bar?');
    await click(button('Cancel'));
    expect(unpair).not.toHaveBeenCalled();
    await click(button('Unpair all devices'));
    await click(button('Unpair all'));
    expect(unpair).toHaveBeenCalledExactlyOnceWith({ path: { id: 7 } });
    expect(container.textContent).toContain('All devices are unpaired.');
    expect(field('Name').value).toBe('Terrace');
    expect(update).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/points-of-sale/7');
    await act(async () => {
      button('Associates').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(document.body.textContent).toContain('Leave without saving?');
  });

  it('cannot close the create, delete and unpair dialogs while their request runs', async () => {
    const dialog = () => document.querySelector('[role="dialog"]');
    let finish: (value: unknown) => void = () => undefined;
    const pending = () =>
      new Promise((resolve) => {
        finish = resolve;
      });

    await open('/points-of-sale');
    create.mockImplementationOnce(pending);
    await click(button('New point of sale'));
    await type(field('Name'), 'Kiosk');
    await click(button('Create'));
    expect(create).toHaveBeenCalledTimes(1);
    await click(button('Close'));
    expect(dialog()).not.toBeNull();
    await act(async () => finish(undefined));
    await click(button('Close'));
    expect(dialog()).toBeNull();

    function usePendingMutation() {
      const [isPending, setIsPending] = useState(false);
      return {
        isPending,
        mutateAsync: async () => {
          setIsPending(true);
          await pending();
          setIsPending(false);
        },
      };
    }
    for (const [action, confirm, hook] of [
      ['Unpair all devices', 'Unpair all', api.useUnpairPointOfSale],
      ['Delete point of sale', 'Delete', api.useDeletePointOfSale],
    ] as const) {
      hook.mockImplementation(usePendingMutation);
      await open('/points-of-sale/7');
      await click(button(action));
      await click(button(confirm));
      await click(button('Close'));
      expect(dialog(), action).not.toBeNull();
      await act(async () => finish(undefined));
      expect(dialog(), action).toBeNull();
    }
  });

  it('explains a failed unpair and clears the error on the next attempt', async () => {
    unpair.mockRejectedValueOnce(failed(404).error);
    await open('/points-of-sale/7');
    await click(button('Unpair all devices'));
    await click(button('Unpair all'));
    expect(container.textContent).toContain('This point of sale no longer exists.');
    expect(container.textContent).not.toContain('All devices are unpaired.');
    await click(button('Unpair all devices'));
    await click(button('Unpair all'));
    expect(container.textContent).not.toContain('This point of sale no longer exists.');
    expect(container.textContent).toContain('All devices are unpaired.');
  });

  it('offers unpairing to whoever may update the till, also without delete', async () => {
    signInWith('delete:PointOfSale');
    await open('/points-of-sale/7');
    expect(container.textContent).toContain('Unpair all devices');
    signInWith('update:PointOfSale');
    await open('/points-of-sale/7');
    expect(container.textContent).toContain('Delete point of sale');
    expect(container.textContent).not.toContain('Unpair all devices');
  });

  it('hides transactions and asks nothing without the permission to read them', async () => {
    signInWith('get:Transaction', 'update:PointOfSale', 'delete:PointOfSale');
    await open('/points-of-sale/7?tab=transactions');
    expect(api.usePointOfSaleTransactions).not.toHaveBeenCalled();
    expect(api.useRoles).toHaveBeenLastCalledWith({ enabled: false });
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(2);
    expect(container.textContent).not.toContain('Save changes');
  });

  it('opens a transaction in the URL and closes it on the same page', async () => {
    const router = await open('/points-of-sale/7?tab=transactions&tpage=2');
    expect(api.usePointOfSaleTransaction).not.toHaveBeenCalled();
    await act(async () => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent?.startsWith('Open transaction 90'))
        ?.click();
    });
    expect(router.state.location.search).toEqual({
      tab: 'transactions',
      tpage: '2',
      transaction: '90',
    });
    expect(api.usePointOfSaleTransaction).toHaveBeenLastCalledWith(90, 7);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Transaction #90');
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[role="dialog"] [aria-label="Close"]')?.click();
    });
    expect(router.state.location.search).toEqual({ tab: 'transactions', tpage: '2' });
  });

  it('says so when a transaction cannot be opened', async () => {
    const text = () => document.querySelector('[role="dialog"]')?.textContent;
    api.usePointOfSaleTransaction.mockReturnValue(failed(403));
    await open('/points-of-sale/7?tab=transactions&transaction=90');
    expect(text()).toContain('no longer exists');
  });

  it('offers a retry when a transaction fails to load', async () => {
    const query = failed(500);
    api.usePointOfSaleTransaction.mockReturnValue(query);
    await open('/points-of-sale/7?tab=transactions&transaction=90');
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[role="dialog"] [role="alert"] button')?.click();
    });
    expect(query.refetch).toHaveBeenCalledTimes(1);
  });

  it('pages through transactions in the URL', async () => {
    const router = await open('/points-of-sale/7?tab=transactions');
    expect(container.textContent).toContain('Bo Buyer');
    await click(button('Next'));
    expect(router.state.location.search).toEqual({ tab: 'transactions', tpage: '2' });
    expect(api.usePointOfSaleTransactions).toHaveBeenLastCalledWith(7, 2);
  });

  it('explains empty associates and retries failed tabs', async () => {
    await open('/points-of-sale/7?tab=associates');
    expect(container.textContent).toContain('This organ has no active members.');
    expect(container.textContent).toContain('Nobody has these roles: Bartender');

    const associates = failed(500);
    api.usePointOfSaleAssociates.mockReturnValue(associates);
    await open('/points-of-sale/7?tab=associates');
    await click(button('Try again'));
    expect(associates.refetch).toHaveBeenCalledTimes(1);

    const transactions = failed(500);
    api.usePointOfSaleTransactions.mockReturnValue(transactions);
    await open('/points-of-sale/7?tab=transactions');
    await click(button('Try again'));
    expect(transactions.refetch).toHaveBeenCalledTimes(1);
  });
});
