// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const apiMocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  useProductsList: vi.fn(),
  useProductSearch: vi.fn(),
  useContainer: vi.fn(),
  useUpdateContainer: vi.fn(),
  useContainersList: vi.fn(),
  useProductCategories: vi.fn(),
  useVatGroups: vi.fn(),
  useCatalogOrgans: vi.fn(),
  useCreateProduct: vi.fn(),
  useCreateContainer: vi.fn(),
  useCreateProductCategory: vi.fn(),
  useUpdateProductCategory: vi.fn(),
  useDeleteProductCategory: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useSession: apiMocks.useSession,
    useProductsList: apiMocks.useProductsList,
    useProductSearch: apiMocks.useProductSearch,
    useContainer: apiMocks.useContainer,
    useUpdateContainer: apiMocks.useUpdateContainer,
    useContainersList: apiMocks.useContainersList,
    useProductCategories: apiMocks.useProductCategories,
    useVatGroups: apiMocks.useVatGroups,
    useCatalogOrgans: apiMocks.useCatalogOrgans,
    useCreateProduct: apiMocks.useCreateProduct,
    useCreateContainer: apiMocks.useCreateContainer,
    useCreateProductCategory: apiMocks.useCreateProductCategory,
    useUpdateProductCategory: apiMocks.useUpdateProductCategory,
    useDeleteProductCategory: apiMocks.useDeleteProductCategory,
  };
});

import { CatalogView } from './CatalogView';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

function idleMutation() {
  return { isPending: false, mutateAsync: vi.fn() };
}

describe('CatalogView', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    apiMocks.useCreateProduct.mockReturnValue(idleMutation());
    apiMocks.useCreateContainer.mockReturnValue(idleMutation());
    apiMocks.useCreateProductCategory.mockReturnValue(idleMutation());
    apiMocks.useUpdateProductCategory.mockReturnValue(idleMutation());
    apiMocks.useDeleteProductCategory.mockReturnValue(idleMutation());
    apiMocks.useProductsList.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: { _pagination: { count: 0 }, records: [] },
      refetch: vi.fn(),
    });
    apiMocks.useContainersList.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: { _pagination: { count: 0 }, records: [] },
      refetch: vi.fn(),
    });
    apiMocks.useProductCategories.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: [{ id: 1, name: 'Drinks' }],
      refetch: vi.fn(),
    });
    apiMocks.useVatGroups.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: [{ id: 1, name: 'High', percentage: 21, hidden: false, deleted: false }],
      refetch: vi.fn(),
    });
    apiMocks.useCatalogOrgans.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: [
        {
          id: 10,
          firstName: 'BAC',
          lastName: '',
          type: 'ORGAN',
          active: true,
          deleted: false,
          canGoIntoDebt: false,
          productSelfService: false,
        },
      ],
      refetch: vi.fn(),
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  async function renderAt(entry = '/catalog') {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const catalogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog',
      component: CatalogView,
    });
    const productRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/products/$productId',
      component: () => <div>product</div>,
    });
    const containerRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/containers/$containerId',
      component: () => <div>container</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, productRoute, containerRoute]),
      history: createMemoryHistory({ initialEntries: [entry] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>,
      );
      await router.load();
    });
  }

  it('defaults category-only narrow roles directly to the Categories tab without firing product/organ queries', async () => {
    apiMocks.useSession.mockReturnValue({
      organs: [],
      can: (action: string, relation: string, resource: string) =>
        action === 'get' && relation === 'all' && resource === 'ProductCategory',
    });

    await renderAt('/catalog');

    expect(container.textContent).toContain('Categories');
    expect(container.textContent).not.toContain('Products');
    expect(container.textContent).not.toContain('Containers');
    expect(apiMocks.useProductsList).toHaveBeenCalledWith(expect.anything(), false);
    expect(apiMocks.useCatalogOrgans).toHaveBeenCalledWith(false);
  });

  it('shows self-service locked notice for a committee seller whose organs lack productSelfService', async () => {
    apiMocks.useSession.mockReturnValue({
      organs: [{ id: 10, firstName: 'BAC', deleted: false, productSelfService: false }],
      can: (action: string, relation: string, resource: string) => {
        if (action === 'get' && relation === 'all') return true;
        if (action === 'create' && relation === 'organ' && (resource === 'Product' || resource === 'Container')) {
          return true;
        }
        return false;
      },
    });

    await renderAt('/catalog');

    expect(container.textContent).toContain('Catalog self-service is not enabled for your organ');
    expect(container.textContent).not.toContain('New product');
  });

  it('shows no-access card when user has zero catalog grants', async () => {
    apiMocks.useSession.mockReturnValue({
      organs: [],
      can: () => false,
    });
    await renderAt('/catalog');
    expect(container.textContent).toContain('No catalog permissions');
  });

  it('renders editable organs notice, switches tabs, opens dialogs, and handles loading/error queries', async () => {
    apiMocks.useSession.mockReturnValue({
      organs: [{ id: 10, firstName: 'BAC', deleted: false, productSelfService: true }],
      can: (action: string, relation: string, resource: string) => {
        if (action === 'get' && relation === 'all') return true;
        if (action === 'create' && relation === 'organ' && (resource === 'Product' || resource === 'Container')) {
          return true;
        }
        return false;
      },
    });
    apiMocks.useCatalogOrgans.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: [
        {
          id: 10,
          firstName: 'BAC',
          lastName: '',
          type: 'ORGAN',
          active: true,
          deleted: false,
          canGoIntoDebt: false,
          productSelfService: true,
        },
      ],
      refetch: vi.fn(),
    });

    await renderAt('/catalog?tab=products');
    expect(container.textContent).toContain('You can manage catalog items for: BAC');

    const newProductBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New product'),
    );
    await act(async () => {
      newProductBtn?.click();
    });
    expect(document.body.textContent).toContain('Create a product owned by an organ');

    const containersTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent?.includes('Containers'),
    ) as HTMLElement | undefined;
    await act(async () => {
      containersTab?.click();
    });

    apiMocks.useProductsList.mockReturnValue({
      isError: true,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    apiMocks.useContainersList.mockReturnValue({
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    await renderAt('/catalog?tab=containers');
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();

    const newContainerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New container'),
    );
    await act(async () => {
      newContainerBtn?.click();
    });
    expect(document.body.textContent).toContain('Create a container for a seller organ');

    apiMocks.useSession.mockReturnValue({
      organs: [],
      can: () => true,
    });
    await renderAt('/catalog?tab=categories');
    const newCatBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New category'),
    );
    await act(async () => {
      newCatBtn?.click();
    });
    expect(document.body.textContent).toContain('Create a root category');

    const editCatBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Edit'),
    );
    await act(async () => {
      editCatBtn?.click();
    });
    expect(document.body.textContent).toContain('Edit category');
  });

  it('wires search, clear filters, retry, and row click callbacks in CatalogView', async () => {
    const refetchProducts = vi.fn();
    const refetchContainers = vi.fn();
    const refetchCategories = vi.fn();

    apiMocks.useSession.mockReturnValue({
      organs: [],
      can: () => true,
    });
    apiMocks.useProductsList.mockReturnValue({
      isError: true,
      isSuccess: false,
      data: undefined,
      refetch: refetchProducts,
    });
    apiMocks.useContainersList.mockReturnValue({
      isError: true,
      isSuccess: false,
      data: undefined,
      refetch: refetchContainers,
    });
    apiMocks.useProductCategories.mockReturnValue({
      isError: true,
      isSuccess: false,
      data: undefined,
      refetch: refetchCategories,
    });

    await renderAt('/catalog?tab=products&q=pils');
    const clearBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Clear filters',
    );
    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Try again',
    );
    await act(async () => {
      clearBtn?.click();
      retryBtn?.click();
    });
    expect(refetchProducts).toHaveBeenCalledTimes(1);

    const searchInput = container.querySelector<HTMLInputElement>('input[type="search"]');
    if (searchInput) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      await act(async () => {
        descriptor?.set?.call(searchInput, 'beer');
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    await renderAt('/catalog?tab=containers');
    const retryCont = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Try again',
    );
    await act(async () => {
      retryCont?.click();
    });
    expect(refetchContainers).toHaveBeenCalledTimes(1);

    await renderAt('/catalog?tab=categories');
    const retryCat = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Try again',
    );
    await act(async () => {
      retryCat?.click();
    });
    expect(refetchCategories).toHaveBeenCalledTimes(1);

    apiMocks.useVatGroups.mockReturnValue({
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    apiMocks.useCatalogOrgans.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: [
        {
          id: 10,
          firstName: 'BAC',
          lastName: '',
          type: 'ORGAN',
          active: true,
          deleted: false,
          canGoIntoDebt: false,
          productSelfService: true,
        },
        {
          id: 11,
          firstName: 'DeletedOrgan',
          lastName: '',
          type: 'ORGAN',
          active: false,
          deleted: true,
          canGoIntoDebt: false,
          productSelfService: false,
        },
      ],
      refetch: vi.fn(),
    });
    apiMocks.useSession.mockReturnValue({
      organs: [],
      can: (action: string, relation: string, resource: string) =>
        action === 'get' && relation === 'all' && resource === 'ProductCategory',
    });
    await renderAt('/catalog?tab=categories');
    expect(container.textContent).not.toContain('New category');
  });

  it('adds a product to a container straight from the list, with Undo and a failure message', async () => {
    const owner = { id: 10, firstName: 'BAC', lastName: '' };
    const lager = {
      id: 7,
      name: 'Lager',
      revision: 1,
      priceInclVat: { amount: 150, currency: 'EUR', precision: 2 },
      category: { id: 1, name: 'Drinks' },
      owner,
    };
    const beers = { id: 3, name: 'Beers', revision: 1, public: false, owner };
    const mutateAsync = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('offline'));
    apiMocks.useSession.mockReturnValue({ organs: [], can: () => true });
    apiMocks.useContainersList.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: { _pagination: { count: 1 }, records: [beers] },
      refetch: vi.fn(),
    });
    apiMocks.useContainer.mockReturnValue({
      isError: false,
      data: { ...beers, products: [] },
      refetch: vi.fn(),
    });
    apiMocks.useProductSearch.mockReturnValue({ isPending: false, data: { records: [lager] } });
    apiMocks.useUpdateContainer.mockReturnValue({ isPending: false, mutateAsync });

    await renderAt('/catalog');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Add product to Beers"]')?.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="Add Lager"]')?.click();
    });
    expect(mutateAsync).toHaveBeenLastCalledWith({ addProductId: 7 });
    expect(document.body.textContent).toContain('Lager added.');

    await act(async () => {
      Array.from(document.querySelectorAll('button'))
        .find((button) => button.textContent === 'Undo')
        ?.click();
    });
    expect(mutateAsync).toHaveBeenLastCalledWith({ removeProductId: 7 });
    expect(document.body.textContent).toContain('Could not remove Lager. Try again.');
  });
});
