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
  useProduct: vi.fn(),
  useContainer: vi.fn(),
  useProductSearch: vi.fn(),
  useProductCategories: vi.fn(),
  useVatGroups: vi.fn(),
  useCatalogOrgans: vi.fn(),
  useUpdateProduct: vi.fn(),
  useDeleteProduct: vi.fn(),
  useUploadProductImage: vi.fn(),
  useDeleteProductImage: vi.fn(),
  useUpdateContainer: vi.fn(),
  useDeleteContainer: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useSession: apiMocks.useSession,
    useProduct: apiMocks.useProduct,
    useContainer: apiMocks.useContainer,
    useProductSearch: apiMocks.useProductSearch,
    useProductCategories: apiMocks.useProductCategories,
    useVatGroups: apiMocks.useVatGroups,
    useCatalogOrgans: apiMocks.useCatalogOrgans,
    useUpdateProduct: apiMocks.useUpdateProduct,
    useDeleteProduct: apiMocks.useDeleteProduct,
    useUploadProductImage: apiMocks.useUploadProductImage,
    useDeleteProductImage: apiMocks.useDeleteProductImage,
    useUpdateContainer: apiMocks.useUpdateContainer,
    useDeleteContainer: apiMocks.useDeleteContainer,
  };
});

import { ContainerDetailView } from './ContainerDetailView';
import { ProductDetailView } from './ProductDetailView';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

function idleMutation() {
  return { isPending: false, mutateAsync: vi.fn() };
}

describe('ProductDetailView and ContainerDetailView', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    apiMocks.useUpdateProduct.mockReturnValue(idleMutation());
    apiMocks.useDeleteProduct.mockReturnValue(idleMutation());
    apiMocks.useUploadProductImage.mockReturnValue(idleMutation());
    apiMocks.useDeleteProductImage.mockReturnValue(idleMutation());
    apiMocks.useUpdateContainer.mockReturnValue(idleMutation());
    apiMocks.useDeleteContainer.mockReturnValue(idleMutation());
    apiMocks.useProductSearch.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: { _pagination: { count: 0 }, records: [] },
      refetch: vi.fn(),
    });
    apiMocks.useProductCategories.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: [],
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
      data: [],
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

  it('skips /product-categories and /users lookups for an update-only product editor', async () => {
    apiMocks.useSession.mockReturnValue({
      user: { id: 5 },
      organs: [],
      can: (action: string, relation: string, resource: string) =>
        (action === 'get' || action === 'update') && relation === 'all' && resource === 'Product',
    });
    apiMocks.useProduct.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: {
        id: 7,
        name: 'Pils',
        revision: 1,
        priceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
        priceExclVat: { amount: 165, currency: 'EUR', precision: 2 },
        vat: { id: 1, percentage: 21, hidden: false },
        category: { id: 2, name: 'Beer' },
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        alcoholPercentage: 5,
        featured: false,
        preferred: false,
        priceList: false,
      },
      refetch: vi.fn(),
    });

    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const catalogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog',
      component: () => <div>catalog</div>,
    });
    const detailRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/products/$productId',
      component: ProductDetailView,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, detailRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>,
      );
      await router.load();
    });

    expect(apiMocks.useProductCategories).toHaveBeenCalledWith(false);
    expect(apiMocks.useCatalogOrgans).toHaveBeenCalledWith(false);
    expect(container.textContent).toContain('Upload image');
    expect(container.textContent).not.toContain('Delete product');
  });

  it('renders seller revenue notice on ContainerDetailView and hides product picker without get:all:Product', async () => {
    apiMocks.useSession.mockReturnValue({
      user: { id: 5 },
      organs: [],
      can: (action: string, relation: string, resource: string) =>
        (action === 'get' || action === 'update') && relation === 'all' && resource === 'Container',
    });
    apiMocks.useContainer.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: {
        id: 3,
        name: 'Borrel',
        revision: 1,
        public: true,
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        products: [],
      },
      refetch: vi.fn(),
    });

    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const catalogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog',
      component: () => <div>catalog</div>,
    });
    const detailRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/containers/$containerId',
      component: ContainerDetailView,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, detailRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/3'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>,
      );
      await router.load();
    });

    expect(apiMocks.useProductSearch).toHaveBeenCalledWith(expect.anything(), false);
    expect(container.textContent).toContain('credited to BAC');
  });

  it('handles 404, generic error, loading, invalid ID, and locked self-service on both detail views', async () => {
    const { ApiError } = await import('@sudosos/api');
    apiMocks.useSession.mockReturnValue({
      user: { id: 5 },
      organs: [{ id: 10, firstName: 'BAC', deleted: false, productSelfService: false }],
      can: () => true,
    });

    apiMocks.useProduct.mockReturnValue({
      isError: true,
      isSuccess: false,
      error: new ApiError(404, 'Not found', {}),
      data: undefined,
      refetch: vi.fn(),
    });
    apiMocks.useContainer.mockReturnValue({
      isError: true,
      isSuccess: false,
      error: new Error('Network down'),
      data: undefined,
      refetch: vi.fn(),
    });

    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const catalogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog',
      component: () => <div>catalog</div>,
    });
    const prodRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/products/$productId',
      component: ProductDetailView,
    });
    const contRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/containers/$containerId',
      component: ContainerDetailView,
    });

    const router1 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/abc'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router1} />
        </I18nextProvider>,
      );
      await router1.load();
    });
    expect(container.textContent).toContain('Product not found');

    const router2 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router2} />
        </I18nextProvider>,
      );
      await router2.load();
    });
    expect(container.textContent).toContain('Product not found');

    const router3 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/3'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router3} />
        </I18nextProvider>,
      );
      await router3.load();
    });
    expect(container.textContent).toContain('Could not load container');

    const router4 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/invalid'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router4} />
        </I18nextProvider>,
      );
      await router4.load();
    });
    expect(container.textContent).toContain('Container not found');

    apiMocks.useProduct.mockReturnValue({
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    apiMocks.useContainer.mockReturnValue({
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });

    const router5 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router5} />
        </I18nextProvider>,
      );
      await router5.load();
    });
    expect(container.querySelector('[data-testid="catalog-product-detail"]')).not.toBeNull();

    const router6 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/3'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router6} />
        </I18nextProvider>,
      );
      await router6.load();
    });
    expect(container.querySelector('[data-testid="catalog-container-detail"]')).not.toBeNull();

    const prodRefetch = vi.fn();
    const contRefetch = vi.fn();
    apiMocks.useProduct.mockReturnValue({
      isError: true,
      isSuccess: false,
      error: new Error('Server 500'),
      data: undefined,
      refetch: prodRefetch,
    });
    apiMocks.useContainer.mockReturnValue({
      isError: true,
      isSuccess: false,
      error: new ApiError(403, 'Forbidden', {}),
      data: undefined,
      refetch: contRefetch,
    });

    const router7 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router7} />
        </I18nextProvider>,
      );
      await router7.load();
    });
    const prodRetryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Try again',
    );
    await act(async () => {
      prodRetryBtn?.click();
    });
    expect(prodRefetch).toHaveBeenCalledTimes(1);

    const router8 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/3'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router8} />
        </I18nextProvider>,
      );
      await router8.load();
    });
    expect(container.textContent).toContain('Container not found');

    apiMocks.useSession.mockReturnValue({
      user: { id: 5 },
      organs: [{ id: 10, firstName: 'BAC', deleted: false, productSelfService: false }],
      can: (action: string, relation: string) => action === 'get' && relation === 'all',
    });
    apiMocks.useProduct.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: {
        id: 7,
        name: 'Locked Pils',
        revision: 1,
        priceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
        priceExclVat: { amount: 165, currency: 'EUR', precision: 2 },
        vat: { id: 1, percentage: 21, hidden: false },
        category: { id: 2, name: 'Beer' },
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        alcoholPercentage: 5,
        featured: false,
        preferred: false,
        priceList: false,
      },
      refetch: vi.fn(),
    });
    apiMocks.useContainer.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: {
        id: 3,
        name: 'Locked Borrel',
        revision: 1,
        public: false,
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        products: [],
      },
      refetch: vi.fn(),
    });

    const router9 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router9} />
        </I18nextProvider>,
      );
      await router9.load();
    });
    expect(container.textContent).toContain('Catalog self-service is disabled for BAC');

    const router10 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/3'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router10} />
        </I18nextProvider>,
      );
      await router10.load();
    });
    expect(container.textContent).toContain('Catalog self-service is disabled for BAC');

    const uploadImage = vi.fn().mockResolvedValue(undefined);
    apiMocks.useUploadProductImage.mockReturnValue({ isPending: false, mutateAsync: uploadImage });
    apiMocks.useSession.mockReturnValue({
      user: { id: 5 },
      organs: [],
      can: () => true,
    });
    apiMocks.useProductCategories.mockReturnValue({
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    apiMocks.useVatGroups.mockReturnValue({
      isError: false,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    const router11 = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router11} />
        </I18nextProvider>,
      );
      await router11.load();
    });
    expect(container.textContent).toContain('Locked Pils');
  });

  it('invokes save, delete, image upload/remove mutations from ProductDetailView and ContainerDetailView', async () => {
    const updateProduct = vi.fn().mockResolvedValue({
      id: 7,
      name: 'Pils 2',
      revision: 2,
      priceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
      priceExclVat: { amount: 165, currency: 'EUR', precision: 2 },
      vat: { id: 1, percentage: 21, hidden: false },
      category: { id: 2, name: 'Beer' },
      owner: { id: 10, firstName: 'BAC', lastName: '' },
      alcoholPercentage: 5,
      featured: false,
      preferred: false,
      priceList: false,
    });
    const deleteProduct = vi.fn().mockResolvedValue(undefined);
    const deleteImage = vi.fn().mockResolvedValue(undefined);
    const updateContainer = vi.fn().mockResolvedValue({
      id: 3,
      name: 'Borrel 2',
      revision: 2,
      public: true,
      owner: { id: 10, firstName: 'BAC', lastName: '' },
      products: [],
    });
    const deleteContainer = vi.fn().mockResolvedValue(undefined);

    apiMocks.useUpdateProduct.mockReturnValue({ isPending: false, mutateAsync: updateProduct });
    apiMocks.useDeleteProduct.mockReturnValue({ isPending: false, mutateAsync: deleteProduct });
    apiMocks.useDeleteProductImage.mockReturnValue({ isPending: false, mutateAsync: deleteImage });
    apiMocks.useUpdateContainer.mockReturnValue({ isPending: false, mutateAsync: updateContainer });
    apiMocks.useDeleteContainer.mockReturnValue({ isPending: false, mutateAsync: deleteContainer });

    apiMocks.useSession.mockReturnValue({
      user: { id: 5 },
      organs: [],
      can: () => true,
    });
    apiMocks.useProduct.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: {
        id: 7,
        name: 'Pils',
        revision: 1,
        priceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
        priceExclVat: { amount: 165, currency: 'EUR', precision: 2 },
        vat: { id: 1, percentage: 21, hidden: false },
        category: { id: 2, name: 'Beer' },
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        alcoholPercentage: 5,
        featured: false,
        preferred: false,
        priceList: false,
        image: 'old.png',
      },
      refetch: vi.fn(),
    });
    apiMocks.useContainer.mockReturnValue({
      isError: false,
      isSuccess: true,
      data: {
        id: 3,
        name: 'Borrel',
        revision: 1,
        public: true,
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        products: [],
      },
      refetch: vi.fn(),
    });

    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const catalogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog',
      component: () => <div>catalog-home</div>,
    });
    const prodRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/products/$productId',
      component: ProductDetailView,
    });
    const contRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/containers/$containerId',
      component: ContainerDetailView,
    });
    const userRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/users/$userId',
      component: () => <div>user</div>,
    });

    const prodRouter = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute, userRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/7'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={prodRouter} />
        </I18nextProvider>,
      );
      await prodRouter.load();
    });

    const nameInput = container.querySelector<HTMLInputElement>('input[name="name"]')!;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    await act(async () => {
      descriptor?.set?.call(nameInput, 'Pils 2');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateProduct).toHaveBeenCalledTimes(1);

    const removeImgBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Remove image'),
    );
    await act(async () => {
      removeImgBtn?.click();
    });
    const confirmRemoveImg = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Remove image');
    await act(async () => {
      confirmRemoveImg?.click();
    });
    expect(deleteImage).toHaveBeenCalledTimes(1);

    const deleteProdBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Delete product'),
    );
    await act(async () => {
      deleteProdBtn?.click();
    });
    const confirmDeleteProd = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Delete product');
    await act(async () => {
      confirmDeleteProd?.click();
    });
    expect(deleteProduct).toHaveBeenCalledTimes(1);

    const contRouter = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, prodRoute, contRoute, userRoute]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/3'] }),
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={contRouter} />
        </I18nextProvider>,
      );
      await contRouter.load();
    });

    const contNameInput = container.querySelector<HTMLInputElement>('input[name="name"]')!;
    await act(async () => {
      descriptor?.set?.call(contNameInput, 'Borrel 2');
      contNameInput.dispatchEvent(new Event('input', { bubbles: true }));
      container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateContainer).toHaveBeenCalledWith({ name: 'Borrel 2', isPublic: true });

    const deleteContBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Delete container'),
    );
    await act(async () => {
      deleteContBtn?.click();
    });
    const confirmDeleteCont = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Delete container');
    await act(async () => {
      confirmDeleteCont?.click();
    });
    expect(deleteContainer).toHaveBeenCalledTimes(1);
  });
});
