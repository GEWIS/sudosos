// @vitest-environment happy-dom
import type {
  ContainerResponse,
  ContainerWithProductsResponse,
  ProductCategoryResponse,
  ProductResponse,
  VatGroupResponse,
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
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCatalogSearch } from '../hooks/catalog.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { CategoriesTabContent } from './CategoriesTabContent';
import { ContainerDetailContent } from './ContainerDetailContent';
import { ContainersTabContent } from './ContainersTabContent';
import { ProductDetailContent } from './ProductDetailContent';
import { ProductsTabContent } from './ProductsTabContent';
import { IDLE_EDITOR } from '../views/editor-support';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

const ORGANS = [{ id: 10, name: 'BAC', productSelfService: true }] as const;
const VAT_GROUPS: readonly VatGroupResponse[] = [
  { id: 1, name: 'High', percentage: 21, hidden: false, deleted: false },
  { id: 2, name: 'Old', percentage: 6, hidden: true, deleted: false },
];
const CATEGORIES: readonly ProductCategoryResponse[] = [
  { id: 1, name: 'Alcohol' },
  { id: 2, name: 'Beer', parent: { id: 1, name: 'Alcohol' } },
];
const PRODUCT: ProductResponse = {
  id: 1,
  name: 'Pilsner',
  revision: 1,
  priceInclVat: { amount: 250, currency: 'EUR', precision: 2 },
  priceExclVat: { amount: 207, currency: 'EUR', precision: 2 },
  vat: { id: 2, percentage: 6, hidden: true },
  category: { id: 2, name: 'Beer' },
  owner: { id: 10, firstName: 'BAC', lastName: '' },
  alcoholPercentage: 5,
  featured: true,
  preferred: true,
  priceList: true,
  image: 'pils.png',
};
const CONTAINER_SUMMARY: ContainerResponse = {
  id: 4,
  name: 'Bar',
  revision: 1,
  public: false,
  owner: { id: 10, firstName: 'BAC', lastName: '' },
  updatedAt: '2026-12-19T12:00:00.000Z',
};
const CONTAINER_DETAIL: ContainerWithProductsResponse = {
  id: 4,
  name: 'Bar',
  revision: 1,
  public: false,
  owner: { id: 10, firstName: 'BAC', lastName: '' },
  products: [PRODUCT],
};

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Catalog tabs and detail components', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  async function renderInRouter(element: ReactNode) {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const routes = ['/catalog', '/catalog/products/$productId', '/catalog/containers/$containerId', '/users/$userId'].map(
      (path) =>
        createRoute({
          getParentRoute: () => rootRoute,
          path,
          component: () => <>{element}</>,
        }),
    );
    const router = createRouter({
      routeTree: rootRoute.addChildren(routes),
      history: createMemoryHistory({ initialEntries: ['/catalog'] }),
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

  it('ProductsTabContent handles search, clear filters, pagination, empty, and error states', async () => {
    const onSearchChange = vi.fn();
    const onClearFilters = vi.fn();
    const onRetry = vi.fn();

    await renderInRouter(
      <ProductsTabContent
        categories={CATEGORIES}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        products={[PRODUCT]}
        search={parseCatalogSearch({
          q: 'Pils',
          owner: '10',
          category: '2',
          vat: '1',
          page: '2',
          pageSize: '20',
          flag: 'featured',
        })}
        showCategoryFilter
        showOwnerFilter
        state="loaded"
        totalCount={45}
        vatGroups={VAT_GROUPS}
      />,
    );

    expect(host.textContent).toContain('Pilsner');
    expect(host.textContent).toContain('Old (6%)');

    const prevBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Previous');
    const nextBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Next');
    const clearBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Clear filters');
    await act(async () => {
      prevBtn?.click();
      nextBtn?.click();
      clearBtn?.click();
    });
    expect(onSearchChange).toHaveBeenCalledWith({ page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ page: 3 });
    expect(onClearFilters).toHaveBeenCalledTimes(1);

    const searchInput = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      setInputValue(searchInput, 'Cola');
    });
    expect(onSearchChange).toHaveBeenCalledWith({ q: 'Cola', page: 1 });

    await renderInRouter(
      <ProductsTabContent
        categories={CATEGORIES}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        products={[
          {
            ...PRODUCT,
            vat: { id: 99, percentage: 15, hidden: false },
            image: null,
            alcoholPercentage: 0,
          },
        ]}
        search={parseCatalogSearch({ q: 'Pils', page: '2', pageSize: '20', flag: 'featured' })}
        showCategoryFilter
        showOwnerFilter
        state="loaded"
        totalCount={45}
        vatGroups={VAT_GROUPS}
      />,
    );
    expect(host.textContent).toContain('15%');

    function findSelectTrigger(label: string): HTMLButtonElement {
      const direct = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      if (direct) return direct;
      const labelEl = Array.from(host.querySelectorAll('label')).find(
        (el) => el.textContent?.trim() === label,
      );
      if (labelEl?.id) {
        const labelled = host.querySelector<HTMLButtonElement>(
          `button[aria-labelledby="${labelEl.id}"]`,
        );
        if (labelled) return labelled;
      }
      throw new Error(`Select trigger not found for label: ${label}`);
    }

    async function pickOption(label: string, index: number) {
      const trigger = findSelectTrigger(label);
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const options = document.querySelectorAll<HTMLElement>('[role="option"]');
      await act(async () => {
        options[index]?.click();
      });
    }

    await pickOption('Owner', 0);
    await pickOption('Category', 0);
    await pickOption('VAT group', 0);
    await pickOption('Flags', 0);
    await pickOption('Rows per page', 1);

    expect(onSearchChange).toHaveBeenCalledWith({ owner: undefined, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ category: undefined, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ vat: undefined, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ pageSize: 50, page: 1 });

    const onSelectProduct = vi.fn();
    await renderInRouter(
      <ProductsTabContent
        categories={CATEGORIES}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        onSelectProduct={onSelectProduct}
        organs={ORGANS}
        products={[
          PRODUCT,
          { ...PRODUCT, id: 99, name: '   ', image: null, alcoholPercentage: 0, featured: false, preferred: false, priceList: false },
        ]}
        search={parseCatalogSearch({})}
        showCategoryFilter={false}
        showOwnerFilter
        state="loaded"
        totalCount={2}
        vatGroups={VAT_GROUPS}
      />,
    );
    const productLink = host.querySelector<HTMLAnchorElement>('tbody a')!;
    await act(async () => {
      productLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
      productLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      productLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      productLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }));
      productLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }));
    });
    expect(onSelectProduct).not.toHaveBeenCalled();
    await act(async () => {
      productLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(onSelectProduct).toHaveBeenCalledWith(PRODUCT.id);
    const productRow = host.querySelector<HTMLTableRowElement>('tbody tr')!;
    await act(async () => {
      productRow.click();
    });
    expect(onSelectProduct).toHaveBeenCalledTimes(2);

    await renderInRouter(
      <ProductsTabContent
        categories={CATEGORIES}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        products={[PRODUCT]}
        search={parseCatalogSearch({})}
        showCategoryFilter
        showOwnerFilter
        state="loaded"
        totalCount={1}
        vatGroups={VAT_GROUPS}
      />,
    );
    await act(async () => {
      host.querySelector<HTMLTableRowElement>('tbody tr')?.click();
    });
    await pickOption('Owner', 1);
    await pickOption('Category', 1);
    await pickOption('VAT group', 1);
    await pickOption('Flags', 1);
    expect(onSearchChange).toHaveBeenCalledWith({ owner: 10, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ category: 1, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ vat: 1, page: 1 });

    await renderInRouter(
      <ProductsTabContent
        categories={[]}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={[]}
        products={[]}
        search={parseCatalogSearch({ q: 'empty' })}
        showCategoryFilter={false}
        showOwnerFilter={false}
        state="loading"
        totalCount={0}
        vatGroups={[]}
      />,
    );
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();

    await renderInRouter(
      <ProductsTabContent
        categories={[]}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={[]}
        products={[]}
        search={parseCatalogSearch({ q: 'empty' })}
        showCategoryFilter={false}
        showOwnerFilter={false}
        state="loaded"
        totalCount={0}
        vatGroups={[]}
      />,
    );
    expect(host.textContent).toContain('No products found');
  });

  it('ContainersTabContent handles loading, error, empty, search, and pagination', async () => {
    const onSearchChange = vi.fn();
    const onClearFilters = vi.fn();
    const onRetry = vi.fn();
    const onAddProducts = vi.fn();

    await renderInRouter(
      <ContainersTabContent
        canAddProducts={() => true}
        containers={[]}
        onAddProducts={onAddProducts}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        search={parseCatalogSearch({ tab: 'containers', q: 'missing' })}
        showOwnerFilter
        state="error"
        totalCount={0}
      />,
    );

    const retryBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Try again');
    await act(async () => {
      retryBtn?.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    const onSelectContainer = vi.fn();
    await renderInRouter(
      <ContainersTabContent
        canAddProducts={() => true}
        containers={[CONTAINER_SUMMARY]}
        onAddProducts={onAddProducts}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        onSelectContainer={onSelectContainer}
        organs={ORGANS}
        search={parseCatalogSearch({ tab: 'containers', page: '2', pageSize: '20' })}
        showOwnerFilter
        state="loaded"
        totalCount={45}
      />,
    );

    const containerLink = host.querySelector<HTMLAnchorElement>('tbody a')!;
    await act(async () => {
      containerLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
      containerLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      containerLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      containerLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }));
      containerLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }));
    });
    expect(onSelectContainer).not.toHaveBeenCalled();
    await act(async () => {
      containerLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(onSelectContainer).toHaveBeenCalledWith(CONTAINER_SUMMARY.id);
    await act(async () => {
      host.querySelector<HTMLTableRowElement>('tbody tr')?.click();
    });
    expect(onSelectContainer).toHaveBeenCalledTimes(2);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[aria-label="Add product to Bar"]')?.click();
    });
    expect(onAddProducts).toHaveBeenCalledWith(CONTAINER_SUMMARY);
    expect(onSelectContainer).toHaveBeenCalledTimes(2);

    const filtersButton = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.startsWith('Filters'),
    );
    expect(filtersButton?.getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      filtersButton?.click();
    });
    expect(filtersButton?.getAttribute('aria-expanded')).toBe('true');

    await renderInRouter(
      <ContainersTabContent
        canAddProducts={() => true}
        containers={[CONTAINER_SUMMARY]}
        onAddProducts={onAddProducts}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        search={parseCatalogSearch({ tab: 'containers', page: '2', pageSize: '20' })}
        showOwnerFilter
        state="loaded"
        totalCount={45}
      />,
    );
    await act(async () => {
      host.querySelector<HTMLTableRowElement>('tbody tr')?.click();
    });

    expect(host.textContent).toContain('Bar');
    expect(host.textContent).toContain('Private');
    const prevBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Previous');
    const nextBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Next');
    await act(async () => {
      prevBtn?.click();
      nextBtn?.click();
    });
    expect(onSearchChange).toHaveBeenCalledWith({ page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ page: 3 });

    const containerSearch = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      setInputValue(containerSearch, 'Drinks');
    });
    expect(onSearchChange).toHaveBeenCalledWith({ q: 'Drinks', page: 1 });

    async function pickContainerOption(label: string, index: number) {
      const direct = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      const labelEl = Array.from(host.querySelectorAll('label')).find(
        (el) => el.textContent?.trim() === label,
      );
      const trigger =
        direct ??
        (labelEl?.id
          ? host.querySelector<HTMLButtonElement>(`button[aria-labelledby="${labelEl.id}"]`)
          : null)!;
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const options = document.querySelectorAll<HTMLElement>('[role="option"]');
      await act(async () => {
        options[index]?.click();
      });
    }

    await pickContainerOption('Owner', 1);
    await pickContainerOption('Visibility', 1);
    await pickContainerOption('Rows per page', 1);

    expect(onSearchChange).toHaveBeenCalledWith({ owner: 10, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ visibility: 'public', page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ pageSize: 50, page: 1 });

    await renderInRouter(
      <ContainersTabContent
        canAddProducts={() => true}
        containers={[{ ...CONTAINER_SUMMARY, public: true, updatedAt: undefined }]}
        onAddProducts={onAddProducts}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        search={parseCatalogSearch({
          tab: 'containers',
          q: 'bar',
          owner: '10',
          visibility: 'public',
          page: '2',
          pageSize: '20',
        })}
        showOwnerFilter
        state="loaded"
        totalCount={45}
      />,
    );
    await pickContainerOption('Owner', 0);
    await pickContainerOption('Visibility', 0);
    expect(onSearchChange).toHaveBeenCalledWith({ owner: undefined, page: 1 });
    expect(onSearchChange).toHaveBeenCalledWith({ visibility: 'all', page: 1 });
    expect(host.textContent).toContain('Public');
    const clearContainersBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Clear filters',
    );
    await act(async () => {
      clearContainersBtn?.click();
    });
    expect(onClearFilters).toHaveBeenCalled();

    await renderInRouter(
      <ContainersTabContent
        canAddProducts={() => true}
        containers={[]}
        onAddProducts={onAddProducts}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        search={parseCatalogSearch({ tab: 'containers', q: 'x' })}
        showOwnerFilter={false}
        state="loading"
        totalCount={0}
      />,
    );
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();

    await renderInRouter(
      <ContainersTabContent
        canAddProducts={() => true}
        containers={[]}
        onAddProducts={onAddProducts}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        onSearchChange={onSearchChange}
        organs={ORGANS}
        search={parseCatalogSearch({ tab: 'containers', q: 'x' })}
        showOwnerFilter={false}
        state="loaded"
        totalCount={0}
      />,
    );
    expect(host.textContent).toContain('No containers found');
  });

  it('CategoriesTabContent filters locally, invokes onEdit, and shows loading/error/empty states', async () => {
    const onEdit = vi.fn();
    const onRetry = vi.fn();
    const onQueryChange = vi.fn();

    await renderInRouter(
      <CategoriesTabContent
        canUpdate
        categories={CATEGORIES}
        onEditCategory={onEdit}
        onQueryChange={onQueryChange}
        onRetry={onRetry}
        query="Beer"
        state="loaded"
      />,
    );

    const searchInput = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      setInputValue(searchInput, 'Alcohol');
    });
    expect(onQueryChange).toHaveBeenCalledWith('Alcohol');
    expect(host.textContent).toContain('Beer');
    expect(host.textContent).toContain('Alcohol');

    const editBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Edit'),
    );
    await act(async () => {
      editBtn?.click();
    });
    expect(onEdit).toHaveBeenCalledWith(CATEGORIES[1]);

    await act(async () => {
      host.querySelector<HTMLTableRowElement>('tbody tr')?.click();
    });
    expect(onEdit).toHaveBeenCalledTimes(2);

    const clearCatBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Clear filters',
    );
    await act(async () => {
      clearCatBtn?.click();
    });
    expect(onQueryChange).toHaveBeenCalledWith('');

    await renderInRouter(
      <CategoriesTabContent
        canUpdate
        categories={[]}
        onEditCategory={onEdit}
        onQueryChange={onQueryChange}
        onRetry={onRetry}
        query=""
        state="loading"
      />,
    );
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();

    await renderInRouter(
      <CategoriesTabContent
        canUpdate={false}
        categories={[]}
        onEditCategory={onEdit}
        onQueryChange={onQueryChange}
        onRetry={onRetry}
        query="nope"
        state="loaded"
      />,
    );
    const emptyClearBtn = Array.from(
      host.querySelector('[data-testid="catalog-categories-filters"]')!.querySelectorAll('button'),
    ).find((b) => b.textContent === 'Clear filters' && !b.disabled);
    await act(async () => {
      emptyClearBtn?.click();
    });
    expect(onQueryChange).toHaveBeenCalledWith('');

    await renderInRouter(
      <CategoriesTabContent
        canUpdate={false}
        categories={[]}
        onEditCategory={onEdit}
        onQueryChange={onQueryChange}
        onRetry={onRetry}
        query=""
        state="error"
      />,
    );
    const retryBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Try again');
    await act(async () => {
      retryBtn?.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    await renderInRouter(
      <CategoriesTabContent
        canUpdate={false}
        categories={[]}
        onEditCategory={onEdit}
        onQueryChange={onQueryChange}
        onRetry={onRetry}
        query=""
        state="loading"
      />,
    );
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();

    await renderInRouter(
      <CategoriesTabContent
        canUpdate={false}
        categories={[]}
        onEditCategory={onEdit}
        onQueryChange={onQueryChange}
        onRetry={onRetry}
        query=""
        state="loaded"
      />,
    );
    expect(host.textContent).toContain('No categories yet');
  });

  it('ProductDetailContent submits edits, handles save/delete errors, and shows locked notice', async () => {
    const onSave = vi
      .fn()
      .mockResolvedValueOnce({ ...PRODUCT, revision: 2, name: 'Pilsner 2' })
      .mockRejectedValueOnce(new Error('Save failed'));
    const onDelete = vi.fn().mockRejectedValueOnce(new Error('Delete failed')).mockResolvedValueOnce(undefined);

    await renderInRouter(
      <ProductDetailContent
        canDelete
        canEdit
        canListCategories
        canOpenUsers
        categories={CATEGORIES}
        isDeleting={false}
        isRemovingImage={false}
        isSaving={false}
        isUploadingImage={false}
        lockedOrganName={null}
        onDelete={onDelete}
        onRemoveImage={vi.fn()}
        onRetry={vi.fn()}
        onSave={onSave}
        onUploadImage={vi.fn()}
        product={PRODUCT}
        state="loaded"
        vatGroups={VAT_GROUPS}
      />,
    );

    const nameInput = host.querySelector<HTMLInputElement>('input[name="name"]')!;
    const form = host.querySelector('form')!;
    await act(async () => {
      setInputValue(nameInput, 'Pilsner 2');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Product saved.');

    await act(async () => {
      setInputValue(nameInput, 'Pilsner 3');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(host.textContent).toContain('Save failed');

    const delBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Delete product'),
    );
    await act(async () => {
      delBtn?.click();
    });
    const cancelDelBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Cancel');
    await act(async () => {
      cancelDelBtn?.click();
    });
    await act(async () => {
      delBtn?.click();
    });
    const confirmBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Delete product');
    await act(async () => {
      confirmBtn?.click();
    });
    expect(host.textContent).toContain('Delete failed');

    await renderInRouter(
      <ProductDetailContent
        canDelete={false}
        canEdit={false}
        canListCategories={false}
        canOpenUsers={false}
        categories={[]}
        isDeleting={false}
        isRemovingImage={false}
        isSaving={false}
        isUploadingImage={false}
        lockedOrganName="BAC"
        onDelete={onDelete}
        onRemoveImage={vi.fn()}
        onRetry={vi.fn()}
        onSave={onSave}
        onUploadImage={vi.fn()}
        product={PRODUCT}
        state="loaded"
        vatGroups={[]}
      />,
    );
    expect(host.textContent).toContain('Catalog self-service is disabled for BAC');

    await renderInRouter(
      <ProductDetailContent
        canDelete
        canEdit
        canListCategories
        canOpenUsers
        categories={CATEGORIES}
        isDeleting
        isRemovingImage={false}
        isSaving
        isUploadingImage={false}
        lockedOrganName={null}
        onDelete={onDelete}
        onRemoveImage={vi.fn()}
        onRetry={vi.fn()}
        onSave={onSave}
        onUploadImage={vi.fn()}
        product={{ ...PRODUCT, alcoholPercentage: 0 }}
        state="loaded"
        vatGroups={VAT_GROUPS}
      />,
    );
    expect(host.textContent).toContain('Saving...');
    const priceInput = host.querySelector<HTMLInputElement>('input[name="priceEuros"]')!;
    const invalidForm = host.querySelector('form')!;
    await act(async () => {
      setInputValue(priceInput, 'not-a-price');
      invalidForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(host.textContent).toContain('Enter a valid non-negative euro amount');
    const switches = Array.from(host.querySelectorAll<HTMLButtonElement>('button[role="switch"]'));
    await act(async () => {
      for (const sw of switches) {
        sw.click();
      }
    });

    const onSaveNoCat = vi.fn().mockResolvedValue({ ...PRODUCT, revision: 2 });
    await renderInRouter(
      <ProductDetailContent
        canDelete={false}
        canEdit
        canListCategories={false}
        canOpenUsers={false}
        categories={[]}
        isDeleting={false}
        isRemovingImage={false}
        isSaving={false}
        isUploadingImage={false}
        lockedOrganName={null}
        onDelete={onDelete}
        onRemoveImage={vi.fn()}
        onRetry={vi.fn()}
        onSave={onSaveNoCat}
        onUploadImage={vi.fn()}
        product={PRODUCT}
        state="loaded"
        vatGroups={[]}
      />,
    );
    const noCatName = host.querySelector<HTMLInputElement>('input[name="name"]')!;
    const noCatForm = host.querySelector('form')!;
    await act(async () => {
      setInputValue(noCatName, 'Pilsner NoCat');
      noCatForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSaveNoCat).toHaveBeenCalledWith(expect.objectContaining({ category: 2 }));
  });

  it('ContainerDetailContent saves edits, adds/removes products, and handles delete errors', async () => {
    const secondProduct: ProductResponse = { ...PRODUCT, id: 2, name: 'Cola' };
    const onSave = vi
      .fn()
      .mockResolvedValueOnce({ ...CONTAINER_DETAIL, revision: 2, name: 'Bar 2' })
      .mockRejectedValueOnce(new Error('Container save boom'));
    const onChange = vi.fn().mockResolvedValue(true);
    const onDelete = vi.fn().mockRejectedValueOnce(new Error('Container delete boom'));

    await renderInRouter(
      <ContainerDetailContent
        canDelete
        canEdit
        canListProducts
        canOpenUsers
        container={CONTAINER_DETAIL}
        isDeleting={false}
        isSaving={false}
        lockedOrganName={null}
        onDelete={onDelete}
        onRetry={vi.fn()}
        onSave={onSave}
        productsEditor={{ ...IDLE_EDITOR, availableProducts: [secondProduct], onChange }}
        state="loaded"
      />,
    );

    const openAddDialogBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Add product',
    );
    await act(async () => {
      openAddDialogBtn?.click();
    });

    const addBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Add');
    await act(async () => {
      addBtn?.click();
    });

    const doneBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Done');
    await act(async () => {
      doneBtn?.click();
    });

    const removeBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Remove Pilsner"]');
    await act(async () => {
      removeBtn?.click();
    });

    const nameInput = host.querySelector<HTMLInputElement>('input[name="name"]')!;
    const form = host.querySelector('form')!;
    await act(async () => {
      setInputValue(nameInput, 'Bar 2');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onChange.mock.calls).toEqual([
      [{ kind: 'added', product: secondProduct }],
      [{ kind: 'removed', product: PRODUCT }],
    ]);
    expect(onSave).toHaveBeenCalledWith({ name: 'Bar 2', isPublic: false });
    expect(host.textContent).toContain('Container saved.');

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(host.textContent).toContain('Container save boom');

    const pubSwitch = host.querySelector<HTMLButtonElement>('button[role="switch"]');
    await act(async () => {
      pubSwitch?.click();
    });

    const delBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Delete container'),
    );
    await act(async () => {
      delBtn?.click();
    });
    const cancelContainerDel = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Cancel');
    await act(async () => {
      cancelContainerDel?.click();
    });
    await act(async () => {
      delBtn?.click();
    });
    const confirmBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Delete container');
    await act(async () => {
      confirmBtn?.click();
    });
    expect(host.textContent).toContain('Container delete boom');

    await renderInRouter(
      <ContainerDetailContent
        canDelete={false}
        canEdit={false}
        canListProducts={false}
        canOpenUsers={false}
        container={{ ...CONTAINER_DETAIL, products: [] }}
        isDeleting={false}
        isSaving={false}
        lockedOrganName="BAC"
        onDelete={onDelete}
        onRetry={vi.fn()}
        onSave={onSave}
        productsEditor={IDLE_EDITOR}
        state="loaded"
      />,
    );
    expect(host.textContent).toContain('Catalog self-service is disabled for BAC');

    await renderInRouter(
      <ContainerDetailContent
        canDelete
        canEdit
        canListProducts={false}
        canOpenUsers={false}
        container={{ ...CONTAINER_DETAIL, public: true }}
        isDeleting
        isSaving
        lockedOrganName={null}
        onDelete={onDelete}
        onRetry={vi.fn()}
        onSave={onSave}
        productsEditor={IDLE_EDITOR}
        state="loaded"
      />,
    );
    expect(host.textContent).toContain('You do not have permission to browse products');
    expect(host.textContent).toContain('Saving...');

    await renderInRouter(
      <ContainerDetailContent
        canDelete={false}
        canEdit
        canListProducts
        canOpenUsers
        container={{ ...CONTAINER_DETAIL, products: [] }}
        isDeleting={false}
        isSaving={false}
        lockedOrganName={null}
        onDelete={onDelete}
        onRetry={vi.fn()}
        onSave={onSave}
        productsEditor={IDLE_EDITOR}
        state="loaded"
      />,
    );
    const openEmptyPickerBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent === 'Add product',
    );
    await act(async () => {
      openEmptyPickerBtn?.click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'No matching products available to add.',
    );
    const closeEmptyPickerBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Done');
    await act(async () => {
      closeEmptyPickerBtn?.click();
    });
    const emptyContName = host.querySelector<HTMLInputElement>('input[name="name"]')!;
    const emptyContForm = host.querySelector('form')!;
    await act(async () => {
      setInputValue(emptyContName, '   ');
      emptyContForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(host.textContent).toContain('Enter a container name.');

    await renderInRouter(
      <ContainerDetailContent
        canDelete={false}
        canEdit={false}
        canListProducts={false}
        canOpenUsers={false}
        container={{
          ...CONTAINER_DETAIL,
          products: [{ ...PRODUCT, featured: true, preferred: true }],
        }}
        isDeleting={false}
        isSaving={false}
        lockedOrganName={null}
        onDelete={onDelete}
        onRetry={vi.fn()}
        onSave={onSave}
        productsEditor={IDLE_EDITOR}
        state="loaded"
      />,
    );
    expect(host.textContent).toContain('Pilsner');
    expect(host.textContent).toContain('Featured');
    expect(host.textContent).toContain('Preferred');
    expect(host.querySelector('[data-testid="container-products-grid"]')).not.toBeNull();
    const listViewBtn = host.querySelector<HTMLButtonElement>('button[aria-label="List view"]');
    await act(async () => {
      listViewBtn?.click();
    });
    expect(host.querySelector('[data-testid="container-products-list"]')).not.toBeNull();
    const gridViewBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Grid view"]');
    await act(async () => {
      gridViewBtn?.click();
    });
    expect(host.querySelector('[data-testid="container-products-grid"]')).not.toBeNull();
  });
  it('ContainerDetailContent keeps an unsaved name while products are saved around it', async () => {
    const props = {
      canDelete: true,
      canEdit: true,
      canListProducts: true,
      canOpenUsers: true,
      isDeleting: false,
      isSaving: false,
      lockedOrganName: null,
      onDelete: vi.fn(),
      onRetry: vi.fn(),
      onSave: vi.fn(),
      state: 'loaded' as const,
    };
    let applyRemoval: () => void = () => {};
    function Harness() {
      const [removed, setRemoved] = useState(false);
      applyRemoval = () => setRemoved(true);
      return (
        <ContainerDetailContent
          {...props}
          container={removed ? { ...CONTAINER_DETAIL, revision: 2, products: [] } : CONTAINER_DETAIL}
          productsEditor={
            removed ? { ...IDLE_EDITOR, lastChange: { kind: 'removed', product: PRODUCT } } : IDLE_EDITOR
          }
        />
      );
    }
    await renderInRouter(<Harness />);
    await act(async () => {
      setInputValue(host.querySelector<HTMLInputElement>('input[name="name"]')!, 'Fridge');
    });
    await act(async () => {
      applyRemoval();
    });
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe('Fridge');
    expect(host.textContent).toContain('Pilsner removed.');
    expect(host.textContent).toContain('Undo');
  });

  it.each(['product', 'container'] as const)(
    'keeps the delete %s dialog open while the request runs',
    async (kind) => {
      let finish: () => void = () => undefined;
      const request = new Promise<void>((resolve) => {
        finish = resolve;
      });
      function Harness() {
        const [isDeleting, setIsDeleting] = useState(false);
        const shared = {
          canDelete: true,
          canEdit: true,
          canOpenUsers: true,
          isDeleting,
          isSaving: false,
          lockedOrganName: null,
          onRetry: vi.fn(),
          onDelete: async () => {
            setIsDeleting(true);
            await request;
            setIsDeleting(false);
          },
        };
        return kind === 'product' ? (
          <ProductDetailContent
            {...shared}
            canListCategories
            categories={CATEGORIES}
            isRemovingImage={false}
            isUploadingImage={false}
            onRemoveImage={vi.fn()}
            onSave={vi.fn()}
            onUploadImage={vi.fn()}
            product={PRODUCT}
            state="loaded"
            vatGroups={VAT_GROUPS}
          />
        ) : (
          <ContainerDetailContent
            {...shared}
            canListProducts
            container={CONTAINER_DETAIL}
            onSave={vi.fn()}
            productsEditor={IDLE_EDITOR}
            state="loaded"
          />
        );
      }
      await renderInRouter(<Harness />);
      const press = (parent: ParentNode, name: string) =>
        act(async () => {
          Array.from(parent.querySelectorAll('button'))
            .find((b) => b.textContent === name || b.getAttribute('aria-label') === name)!
            .click();
        });
      const dialog = () => document.querySelector('[role="dialog"]');

      await press(host, `Delete ${kind}`);
      await press(dialog()!, `Delete ${kind}`);
      await press(dialog()!, 'Close');
      expect(dialog()).not.toBeNull();

      await act(async () => finish());
      expect(dialog()).toBeNull();
    },
  );
});
