// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  getAllContainersQueryKey,
  getAllProductCategoriesQueryKey,
  getAllProductsQueryKey,
  getProductsContainerQueryKey,
  getPublicContainersQueryKey,
  getSingleContainerQueryKey,
  getSingleProductCategoryQueryKey,
  getSingleProductQueryKey,
} from '../generated/@tanstack/react-query.gen';
import type { ContainerWithProductsResponse } from '../generated/types.gen';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import { hasSameSessionClaims } from '../token';
import {
  allProductCategoriesOptions,
  CATALOG_LOOKUP_PAGE_SIZE,
  CATALOG_PAGE_SIZE,
  catalogOrgansOptions,
  containerDetailOptions,
  containersListOptions,
  createContainerOptions,
  createProductCategoryOptions,
  createProductOptions,
  deleteContainerOptions,
  deleteProductCategoryOptions,
  deleteProductImageOptions,
  deleteProductOptions,
  productDetailOptions,
  productsListOptions,
  updateContainerOptions,
  updateProductCategoryOptions,
  updateProductOptions,
  uploadProductImageOptions,
  useCatalogOrgans,
  useContainer,
  useContainersList,
  useCreateContainer,
  useCreateProduct,
  useCreateProductCategory,
  useDeleteContainer,
  useDeleteProduct,
  useDeleteProductCategory,
  useDeleteProductImage,
  useProduct,
  useProductCategories,
  useProductSearch,
  useProductsList,
  useUpdateContainer,
  useUpdateProduct,
  useUpdateProductCategory,
  useUploadProductImage,
} from './catalog';
import { allVatGroupsOptions, useVatGroups } from './vat-groups';

function makeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, ...payload }));
  return `${header}.${body}.sig`;
}

function makeFetchRecorder(handler?: (request: Request) => Response | Promise<Response>) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const fetchMock = vi.fn(async (input: Request | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const cloned = request.clone();
    const raw = await cloned.text();
    let parsed: unknown;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = raw;
      }
    }
    calls.push({ method: request.method, url: request.url, body: parsed });
    if (handler) {
      return handler(request);
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

const CONTAINER = {
  id: 7,
  name: 'Beers',
  revision: 4,
  public: false,
  owner: { id: 10, firstName: 'BAC', lastName: '' },
  products: [{ id: 1 }, { id: 2 }],
} as ContainerWithProductsResponse;

describe('catalog domain query options', () => {
  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sets staleTime: 0 and retry: false on all catalog query options', () => {
    const allOptions = [
      productsListOptions({ page: 1 }),
      productDetailOptions(1),
      containersListOptions({ page: 1 }),
      containerDetailOptions(2),
      allProductCategoriesOptions(),
      allVatGroupsOptions(),
      catalogOrgansOptions(),
    ];
    for (const options of allOptions) {
      expect(options.staleTime).toBe(0);
      expect(options.retry).toBe(false);
    }
  });

  it('serializes server filters and pagination for productsListOptions', async () => {
    const { calls } = makeFetchRecorder(() =>
      Response.json({
        _pagination: { take: CATALOG_PAGE_SIZE, skip: 20, count: 0 },
        records: [],
      }),
    );
    const client = createSudososQueryClient();
    const opts = productsListOptions({
      page: 2,
      productName: 'Pils',
      ownerId: 4,
      categoryId: 2,
      vatGroupId: 1,
      featured: true,
      preferred: false,
      priceList: true,
      alcoholic: true,
    });
    await new QueryObserver(client, opts as never).fetchOptimistic(opts as never);

    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/products');
    expect(url.searchParams.get('take')).toBe(String(CATALOG_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('20');
    expect(url.searchParams.get('productName')).toBe('Pils');
    expect(url.searchParams.get('ownerId')).toBe('4');
    expect(url.searchParams.get('categoryId')).toBe('2');
    expect(url.searchParams.get('vatGroupId')).toBe('1');
    expect(url.searchParams.get('featured')).toBe('true');
    expect(url.searchParams.get('preferred')).toBe('false');
    expect(url.searchParams.get('priceList')).toBe('true');
    expect(url.searchParams.get('alcoholic')).toBe('true');
  });

  it('serializes server filters and pagination for containersListOptions', async () => {
    const { calls } = makeFetchRecorder(() =>
      Response.json({
        _pagination: { take: CATALOG_PAGE_SIZE, skip: 0, count: 0 },
        records: [],
      }),
    );
    const client = createSudososQueryClient();
    const opts = containersListOptions({
      page: 1,
      containerName: 'Bar',
      ownerId: 7,
      isPublic: true,
    });
    await new QueryObserver(client, opts as never).fetchOptimistic(opts as never);

    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/containers');
    expect(url.searchParams.get('containerName')).toBe('Bar');
    expect(url.searchParams.get('ownerId')).toBe('7');
    expect(url.searchParams.get('public')).toBe('true');
  });

  it('loops across multiple take=500 pages for categories, vat groups, and organs', async () => {
    const { calls } = makeFetchRecorder((request) => {
      const url = new URL(request.url);
      const skip = Number(url.searchParams.get('skip') ?? '0');
      if (url.pathname === '/product-categories') {
        return Response.json({
          _pagination: { take: CATALOG_LOOKUP_PAGE_SIZE, skip, count: 2 },
          records: skip === 0 ? [{ id: 1, name: 'Drinks' }] : [{ id: 2, name: 'Beer' }],
        });
      }
      if (url.pathname === '/vat-groups') {
        return Response.json({
          _pagination: { take: CATALOG_LOOKUP_PAGE_SIZE, skip, count: 1 },
          records: [{ id: 1, name: 'High', percentage: 21, hidden: false, deleted: false }],
        });
      }
      return Response.json({
        _pagination: { take: CATALOG_LOOKUP_PAGE_SIZE, skip, count: 1 },
        records: [
          {
            id: 9,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: true,
            deleted: false,
            canGoIntoDebt: false,
            productSelfService: true,
          },
        ],
      });
    });

    const client = createSudososQueryClient();
    const categories = await client.fetchQuery(allProductCategoriesOptions());
    const vatGroups = await client.fetchQuery(allVatGroupsOptions());
    const organs = await client.fetchQuery(catalogOrgansOptions());

    expect(categories.map((c) => c.id)).toEqual([1, 2]);
    expect(vatGroups).toHaveLength(1);
    expect(organs[0]?.productSelfService).toBe(true);
    expect(calls.filter((c) => new URL(c.url).pathname === '/product-categories')).toHaveLength(2);
    const organUrl = new URL(
      calls.find((c) => new URL(c.url).pathname === '/users')!.url,
    );
    expect(organUrl.searchParams.get('type')).toBe('ORGAN');
    expect(organUrl.searchParams.get('deleted')).toBe('false');
  });

  it('tracks productSelfService changes in hasSameSessionClaims', () => {
    const a = makeJwt({
      user: { id: 1 },
      organs: [{ id: 10, deleted: false, productSelfService: false }],
    });
    const b = makeJwt({
      user: { id: 1 },
      organs: [{ id: 10, deleted: false, productSelfService: true }],
    });
    expect(hasSameSessionClaims(a, b)).toBe(false);
    expect(hasSameSessionClaims(b, b)).toBe(true);
  });
});

describe('catalog domain mutation invalidations and hooks', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('invalidates cascading container and product keys across all catalog mutations', async () => {
    const client = createSudososQueryClient();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();

    await createProductOptions(client).onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllProducts' }] });

    invalidateSpy.mockClear();
    await updateProductOptions(client, 12).onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: getSingleProductQueryKey({ path: { id: 12 } }),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllProducts' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllContainers' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getPublicContainers' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getSingleContainer' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getProductsContainer' }] });

    invalidateSpy.mockClear();
    await deleteProductOptions(client).onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getSingleProduct' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllContainers' }] });

    invalidateSpy.mockClear();
    await uploadProductImageOptions(client, 12).onSuccess();
    await deleteProductImageOptions(client, 12).onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: getSingleProductQueryKey({ path: { id: 12 } }),
    });

    invalidateSpy.mockClear();
    await createContainerOptions(client).onSuccess();
    updateContainerOptions(client, 7).onSuccess(CONTAINER);
    await deleteContainerOptions(client).onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: getSingleContainerQueryKey({ path: { id: 7 } }),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllContainers' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getPublicContainers' }] });

    invalidateSpy.mockClear();
    await createProductCategoryOptions(client).onSuccess();
    await updateProductCategoryOptions(client, 5).onSuccess();
    await deleteProductCategoryOptions(client).onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [{ _id: 'getAllProductCategories' }],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: getSingleProductCategoryQueryKey({ path: { id: 5 } }),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllProducts' }] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getSingleProduct' }] });

    expect(getAllProductsQueryKey()).toBeDefined();
    expect(getAllContainersQueryKey()).toBeDefined();
    expect(getPublicContainersQueryKey()).toBeDefined();
    expect(getProductsContainerQueryKey({ path: { id: 1 } })).toBeDefined();
    expect(getAllProductCategoriesQueryKey()).toBeDefined();
  });

  it('refreshes points of sale after a change that reaches their menus', async () => {
    const client = createSudososQueryClient();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    for (const refresh of [
      () => updateProductOptions(client, 12).onSuccess(),
      () => deleteProductOptions(client).onSuccess(),
      () => updateContainerOptions(client, 7).onSuccess(CONTAINER),
      () => deleteContainerOptions(client).onSuccess(),
    ]) {
      invalidateSpy.mockClear();
      await refresh();
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllPointsOfSale' }] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getSinglePointOfSale' }] });
    }
  });

  it('changes only what was asked, on top of the products the container holds now', async () => {
    const { calls } = makeFetchRecorder((request) =>
      Response.json(request.method === 'GET' ? CONTAINER : { ...CONTAINER, revision: 5 }),
    );
    const client = createSudososQueryClient();
    const options = updateContainerOptions(client, 7);

    await options.mutationFn({ addProductId: 3 });
    await options.mutationFn({ removeProductId: 1 });
    await options.mutationFn({ addProductId: 2 });
    const updated = await options.mutationFn({ name: 'Fridge', isPublic: true });
    options.onSuccess(updated);

    expect(calls.map((call) => call.method)).toEqual([
      'GET',
      'PUT',
      'GET',
      'PUT',
      'GET',
      'PUT',
      'GET',
      'PUT',
    ]);
    expect(calls.filter((call) => call.method === 'PUT').map((call) => call.body)).toEqual([
      { name: 'Beers', public: false, products: [1, 2, 3] },
      { name: 'Beers', public: false, products: [2] },
      { name: 'Beers', public: false, products: [1, 2] },
      { name: 'Fridge', public: true, products: [1, 2] },
    ]);
    expect(options.scope).toEqual({ id: 'container-7' });
    expect(client.getQueryData(getSingleContainerQueryKey({ path: { id: 7 } }))).toEqual({
      ...CONTAINER,
      revision: 5,
    });
  });

  it('mounts all catalog React hooks cleanly inside SudososApiProvider', () => {
    makeFetchRecorder(() =>
      Response.json({ _pagination: { take: 20, skip: 0, count: 0 }, records: [] }),
    );
    function Probe() {
      useProductsList({ page: 1 }, false);
      useProductSearch('Pils', false);
      useProduct(1, false);
      useContainersList({ page: 1 }, false);
      useContainer(1, false);
      useProductCategories(false);
      useVatGroups(false);
      useCatalogOrgans(false);
      useCreateProduct();
      useUpdateProduct(1);
      useDeleteProduct();
      useUploadProductImage(1);
      useDeleteProductImage(1);
      useCreateContainer();
      useUpdateContainer(1);
      useDeleteContainer();
      useCreateProductCategory();
      useUpdateProductCategory(1);
      useDeleteProductCategory();
      return <div>ok</div>;
    }

    act(() => {
      root.render(
        <SudososApiProvider>
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(container.textContent).toBe('ok');
  });
});
