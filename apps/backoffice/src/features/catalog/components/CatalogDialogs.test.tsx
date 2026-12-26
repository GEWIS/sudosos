// @vitest-environment happy-dom
import {
  ApiError,
  type ProductCategoryResponse,
  type ProductResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const apiMocks = vi.hoisted(() => ({
  useCreateProduct: vi.fn(),
  useCreateContainer: vi.fn(),
  useCreateProductCategory: vi.fn(),
  useUpdateProductCategory: vi.fn(),
  useDeleteProductCategory: vi.fn(),
  useProductsList: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useCreateProduct: apiMocks.useCreateProduct,
    useCreateContainer: apiMocks.useCreateContainer,
    useCreateProductCategory: apiMocks.useCreateProductCategory,
    useUpdateProductCategory: apiMocks.useUpdateProductCategory,
    useDeleteProductCategory: apiMocks.useDeleteProductCategory,
    useProductsList: apiMocks.useProductsList,
  };
});

import { AddProductsDialog } from './AddProductsDialog';
import { CategoryDialog } from './CategoryDialog';
import { CreateContainerDialog } from './CreateContainerDialog';
import { CreateProductDialog } from './CreateProductDialog';
import type { ContainerProductsEditor } from '../hooks/useContainerProducts';
import { IDLE_EDITOR, useFakeContainerEditor } from '../views/editor-support';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

const ORGANS = [
  { id: 10, name: 'BAC', productSelfService: true },
  { id: 11, name: 'Cie', productSelfService: true },
] as const;

const VAT_GROUPS: readonly VatGroupResponse[] = [
  { id: 1, name: 'Low', percentage: 9, hidden: false, deleted: false },
  { id: 2, name: 'High', percentage: 21, hidden: false, deleted: false },
  { id: 3, name: 'Legacy', percentage: 6, hidden: true, deleted: false },
];

const CATEGORIES: readonly ProductCategoryResponse[] = [
  { id: 1, name: 'Alcohol' },
  { id: 2, name: 'Beer', parent: { id: 1, name: 'Alcohol' } },
  { id: 3, name: 'Dark beers', parent: { id: 2, name: 'Beer' } },
];

const SAMPLE_PRODUCTS: readonly ProductResponse[] = [
  {
    id: 100,
    name: 'Craft Pilsner',
    revision: 1,
    priceInclVat: { amount: 250, currency: 'EUR', precision: 2 },
    priceExclVat: { amount: 207, currency: 'EUR', precision: 2 },
    vat: { id: 2, percentage: 21, hidden: false },
    category: { id: 2, name: 'Beer' },
    owner: { id: 10, firstName: 'BAC', lastName: '' },
    image: null,
    alcoholPercentage: 5.2,
    featured: true,
    preferred: false,
    priceList: false,
  },
];

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function AddDialogHarness({
  base,
  onOpenChange,
}: {
  base: ContainerProductsEditor;
  onOpenChange: (open: boolean) => void;
}) {
  const { editor, products } = useFakeContainerEditor(base, SAMPLE_PRODUCTS);
  return (
    <AddProductsDialog
      container={{
        id: 5,
        name: 'Beers',
        revision: 1,
        public: false,
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        products,
      }}
      containerName="Beers"
      editor={editor}
      onOpenChange={onOpenChange}
      open
    />
  );
}

function findButton(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll('button')).find((button) =>
    button.textContent?.includes(text),
  );
}

describe('Catalog dialogs', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    apiMocks.useDeleteProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn(),
    });
    apiMocks.useProductsList.mockReturnValue({
      isSuccess: true,
      isError: false,
      data: { _pagination: { count: 1 }, records: SAMPLE_PRODUCTS },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  it('CreateProductDialog submits valid product, handles errors, and validates empty inputs', async () => {
    const mutateAsync = vi.fn().mockResolvedValueOnce({ id: 77, name: 'Tripel' });
    apiMocks.useCreateProduct.mockReturnValue({ isPending: false, mutateAsync });
    const onCreated = vi.fn();
    const onOpenChange = vi.fn();

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateProductDialog
            categories={[CATEGORIES[0]!]}
            onCreated={onCreated}
            onOpenChange={onOpenChange}
            open
            organs={[ORGANS[0]]}
            vatGroups={[VAT_GROUPS[1]!]}
          />
        </I18nextProvider>,
      );
    });

    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Enter a product name.');

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    const priceInput = document.querySelector<HTMLInputElement>('input[name="priceEuros"]');
    const alcoholInput = document.querySelector<HTMLInputElement>('input[name="alcoholPercentage"]');
    expect(nameInput).not.toBeNull();
    expect(priceInput).not.toBeNull();
    expect(alcoholInput).not.toBeNull();

    async function selectFirst(label: string) {
      const trigger = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const option = document.querySelector<HTMLElement>('[role="option"]');
      await act(async () => {
        option?.click();
      });
    }

    await selectFirst('VAT group');
    await selectFirst('Category');

    await act(async () => {
      setInputValue(nameInput!, 'Tripel');
      setInputValue(priceInput!, '3.50');
      setInputValue(alcoholInput!, '8.5');
    });
    expect(document.body.textContent).toContain('Excl. VAT preview:');

    const featuredCheckbox = document.querySelector<HTMLButtonElement>('button[role="checkbox"]');
    const allCheckboxes = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]'),
    );
    await act(async () => {
      for (const box of allCheckboxes) {
        box.click();
      }
    });
    expect(featuredCheckbox).not.toBeNull();

    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mutateAsync).toHaveBeenCalledWith({
      body: expect.objectContaining({
        name: 'Tripel',
        ownerId: 10,
        priceInclVat: { amount: 350, currency: 'EUR', precision: 2 },
        alcoholPercentage: 8.5,
        featured: true,
        preferred: true,
        priceList: true,
      }),
    });
    expect(onCreated).toHaveBeenCalledWith(77);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    mutateAsync.mockRejectedValueOnce(new Error('Server rejected'));
    await selectFirst('VAT group');
    await selectFirst('Category');
    await act(async () => {
      setInputValue(nameInput!, 'Tripel 2');
      setInputValue(priceInput!, '2.00');
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Server rejected');

    mutateAsync.mockRejectedValueOnce('plain-error');
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateProductDialog
            categories={[CATEGORIES[0]!]}
            onCreated={onCreated}
            onOpenChange={onOpenChange}
            open
            organs={[ORGANS[0]]}
            vatGroups={[VAT_GROUPS[1]!]}
          />
        </I18nextProvider>,
      );
    });

    const cancelButton = Array.from(document.querySelectorAll('button')).find(
      (btn) => btn.textContent === 'Cancel',
    );
    await act(async () => {
      cancelButton?.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    apiMocks.useCreateProduct.mockReturnValue({ isPending: true, mutateAsync });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateProductDialog
            categories={CATEGORIES}
            key="multi"
            onCreated={onCreated}
            onOpenChange={onOpenChange}
            open
            organs={ORGANS}
            vatGroups={VAT_GROUPS}
          />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain('Creating...');
    const emptyForm = document.querySelector('form');
    await act(async () => {
      emptyForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Select an owning organ.');
  });

  it('CreateContainerDialog adds/removes products, submits, and shows API errors', async () => {
    const mutateAsync = vi.fn().mockResolvedValueOnce({ id: 55, name: 'Bar' });
    apiMocks.useCreateContainer.mockReturnValue({ isPending: false, mutateAsync });
    const onCreated = vi.fn();
    const onOpenChange = vi.fn();

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateContainerDialog
            canListProducts
            onCreated={onCreated}
            onOpenChange={onOpenChange}
            open
            organs={[ORGANS[0]]}
          />
        </I18nextProvider>,
      );
    });

    const addButton = Array.from(document.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Add'),
    );
    await act(async () => {
      addButton?.click();
    });
    expect(document.body.textContent).toContain('Craft Pilsner');

    const removeButton = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Craft Pilsner"]',
    );
    await act(async () => {
      removeButton?.click();
    });

    const addButtonAgain = Array.from(document.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Add'),
    );
    await act(async () => {
      addButtonAgain?.click();
    });

    const pickerInput = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (pickerInput) {
      await act(async () => {
        setInputValue(pickerInput, 'Pils');
      });
    }
    const publicCheckbox = document.querySelector<HTMLButtonElement>('button[role="checkbox"]');
    await act(async () => {
      publicCheckbox?.click();
    });

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    const form = document.querySelector('form');
    await act(async () => {
      setInputValue(nameInput!, 'Bar Menu');
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mutateAsync).toHaveBeenCalledWith({
      body: {
        name: 'Bar Menu',
        ownerId: 10,
        public: true,
        products: [100],
      },
    });
    expect(onCreated).toHaveBeenCalledWith(55);

    mutateAsync.mockRejectedValueOnce(new Error('Boom container'));
    await act(async () => {
      setInputValue(nameInput!, 'Bar Menu 2');
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Boom container');

    const cancelContainerBtn = Array.from(document.querySelectorAll('button')).find(
      (btn) => btn.textContent === 'Cancel',
    );
    await act(async () => {
      cancelContainerBtn?.click();
    });

    apiMocks.useCreateContainer.mockReturnValue({ isPending: true, mutateAsync });
    apiMocks.useProductsList.mockReturnValue({
      isSuccess: true,
      isError: false,
      data: { _pagination: { count: 0 }, records: [] },
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateContainerDialog
            canListProducts
            key="empty-multi"
            onCreated={onCreated}
            onOpenChange={onOpenChange}
            open
            organs={ORGANS}
          />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain('Creating...');
    const emptySearchInput = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (emptySearchInput) {
      await act(async () => {
        setInputValue(emptySearchInput, 'nomatch');
      });
    }
    const emptyContainerForm = document.querySelector('form');
    await act(async () => {
      emptyContainerForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Select a seller organ.');
    expect(document.body.textContent).toContain('Enter a container name.');

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateContainerDialog
            canListProducts={false}
            key="no-read"
            onCreated={onCreated}
            onOpenChange={onOpenChange}
            open
            organs={[ORGANS[0]]}
          />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).not.toContain('Add product');
  });

  it('CategoryDialog creates a root category and edits an existing category with error handling', async () => {
    const createMutate = vi.fn().mockResolvedValueOnce({ id: 9, name: 'Snacks' });
    const updateMutate = vi
      .fn()
      .mockResolvedValueOnce({ id: 2, name: 'Craft Beer' })
      .mockRejectedValueOnce(new Error('Cycle detected'));
    apiMocks.useCreateProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: createMutate,
    });
    apiMocks.useUpdateProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: updateMutate,
    });
    const onOpenChange = vi.fn();

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            categories={CATEGORIES}
            editingCategory={null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    const form = document.querySelector('form');
    await act(async () => {
      setInputValue(nameInput!, 'Snacks');
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createMutate).toHaveBeenCalledWith({ body: { name: 'Snacks' } });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            categories={CATEGORIES}
            editingCategory={CATEGORIES[1] ?? null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });

    const editName = document.querySelector<HTMLInputElement>('input[name="name"]');
    const editForm = document.querySelector('form');
    await act(async () => {
      setInputValue(editName!, 'Craft Beer');
      editForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateMutate).toHaveBeenCalledWith({
      path: { id: 2 },
      body: { name: 'Craft Beer', parentCategoryId: 1 },
    });

    await act(async () => {
      editForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Cycle detected');

    apiMocks.useUpdateProductCategory.mockReturnValue({
      isPending: true,
      mutateAsync: updateMutate,
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            categories={CATEGORIES}
            editingCategory={CATEGORIES[0] ?? null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain('Saving...');

    apiMocks.useCreateProductCategory.mockReturnValue({
      isPending: true,
      mutateAsync: createMutate,
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            categories={CATEGORIES}
            editingCategory={null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain('Creating...');
    const emptyCatForm = document.querySelector('form');
    await act(async () => {
      emptyCatForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Enter a category name.');
    const cancelCatBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Cancel',
    );
    await act(async () => {
      cancelCatBtn?.click();
    });

    const updateRootMutate = vi.fn().mockResolvedValueOnce({ id: 1, name: 'Drinks Root' });
    apiMocks.useUpdateProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: updateRootMutate,
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            categories={CATEGORIES}
            editingCategory={CATEGORIES[0] ?? null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });
    const rootCatForm = document.querySelector('form');
    await act(async () => {
      rootCatForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateRootMutate).toHaveBeenCalledWith({
      path: { id: 1 },
      body: { name: 'Alcohol', parentCategoryId: null },
    });

    const deleteMutate = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(409, 'Has children', { code: 'PRODUCT_CATEGORY_HAS_CHILDREN' }),
      )
      .mockRejectedValueOnce(new Error('Delete boom'))
      .mockResolvedValueOnce(undefined);
    apiMocks.useCreateProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: createMutate,
    });
    apiMocks.useDeleteProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: deleteMutate,
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            canDelete
            categories={CATEGORIES}
            editingCategory={CATEGORIES[2] ?? null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });
    const clickButton = async (label: string) => {
      const dialog = Array.from(document.querySelectorAll('[role="dialog"]')).at(-1);
      const btn = Array.from(dialog?.querySelectorAll('button') ?? []).find(
        (b) => b.textContent?.trim() === label,
      );
      await act(async () => {
        btn?.click();
      });
    };
    await clickButton('Delete category');
    expect(document.body.textContent).toContain('Delete Dark beers?');
    expect(document.body.textContent).toContain('Historical products keep this category.');
    await clickButton('Cancel');
    expect(document.body.textContent).toContain('Delete category');
    await clickButton('Delete category');
    await clickButton('Delete');
    expect(document.body.textContent).toContain(
      'Remove or move subcategories before deleting this category.',
    );
    await clickButton('Delete category');
    await clickButton('Delete');
    expect(document.body.textContent).toContain('Delete boom');
    await clickButton('Delete category');
    await clickButton('Delete');
    expect(deleteMutate).toHaveBeenCalledWith({ path: { id: 3 } });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    apiMocks.useDeleteProductCategory.mockReturnValue({
      isPending: true,
      mutateAsync: deleteMutate,
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            canDelete
            categories={CATEGORIES}
            editingCategory={CATEGORIES[2] ?? null}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain('Deleting...');
  });

  async function renderAddDialog(
    overrides: Partial<ContainerProductsEditor>,
    onOpenChange: (open: boolean) => void = vi.fn(),
  ) {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <AddDialogHarness base={{ ...IDLE_EDITOR, ...overrides }} onOpenChange={onOpenChange} />
        </I18nextProvider>,
      );
    });
  }

  it('AddProductsDialog switches to inline create mode, creates a product, and auto-adds it to the container', async () => {
    const createdProduct: ProductResponse = {
      ...SAMPLE_PRODUCTS[0]!,
      id: 777,
      name: 'House Lager',
    };
    const mutateAsync = vi.fn().mockResolvedValueOnce(createdProduct);
    apiMocks.useCreateProduct.mockReturnValue({ isPending: false, mutateAsync });

    const onChange = vi.fn().mockResolvedValue(true);
    const onOpenChange = vi.fn();
    await renderAddDialog(
      {
        canCreateProduct: true,
        createProductCategories: CATEGORIES,
        createProductOrgans: ORGANS,
        createProductVatGroups: VAT_GROUPS,
        onChange,
        productSearch: 'House Lager',
      },
      onOpenChange,
    );

    const newProductBtn = Array.from(document.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('New product'),
    );
    await act(async () => {
      newProductBtn?.click();
    });
    expect(document.body.textContent).toContain('Create a product and add it to Beers right away.');

    const backBtn = Array.from(document.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Back to products'),
    );
    await act(async () => {
      backBtn?.click();
    });
    expect(document.body.textContent).toContain('No matching products available to add.');

    await act(async () => {
      findButton('New product')?.click();
    });

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    expect(nameInput?.value).toBe('House Lager');
    const vatTrigger = document.querySelector<HTMLButtonElement>('[aria-label="VAT group"]');
    expect(vatTrigger?.textContent).toContain('Low (9%)');

    const alcoholInput = document.querySelector<HTMLInputElement>('input[name="alcoholPercentage"]');
    await act(async () => {
      setInputValue(alcoholInput!, '120');
      document.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain(
      'Enter a percentage between 0 and 100 (up to 2 decimals).',
    );

    await act(async () => {
      setInputValue(alcoholInput!, '5');
    });
    expect(vatTrigger?.textContent).toContain('High (21%)');

    await act(async () => {
      setInputValue(alcoholInput!, '0');
    });
    expect(vatTrigger?.textContent).toContain('Low (9%)');

    await act(async () => {
      vatTrigger?.click();
    });
    const vatOptions = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
    await act(async () => {
      vatOptions[1]?.click();
    });
    expect(vatTrigger?.textContent).toContain('High (21%)');

    await act(async () => {
      setInputValue(alcoholInput!, '0');
    });
    expect(vatTrigger?.textContent).toContain('High (21%)');

    const priceInput = document.querySelector<HTMLInputElement>('input[name="priceEuros"]');
    await act(async () => {
      setInputValue(priceInput!, '2.50');
    });

    expect(document.querySelector('[aria-label="Category"]')?.textContent).toContain('Beer');

    const form = document.querySelector('form');
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mutateAsync).toHaveBeenCalledWith({
      body: expect.objectContaining({
        ownerId: 10,
        name: 'House Lager',
        priceInclVat: { amount: 250, currency: 'EUR', precision: 2 },
      }),
    });
    expect(mutateAsync).toHaveBeenCalledWith({ body: expect.objectContaining({ category: 2 }) });
    expect(onChange).toHaveBeenCalledWith({ kind: 'created', product: createdProduct });
    expect(document.body.textContent).toContain('House Lager created and added.');
    expect(document.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('');

    await act(async () => {
      findButton('Undo')?.click();
    });
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'removed', product: createdProduct });
    expect(document.body.textContent).toContain('House Lager removed.');

    await act(async () => {
      setInputValue(document.querySelector<HTMLInputElement>('input[type="search"]')!, 'Pils');
    });
    expect(document.body.textContent).not.toContain('House Lager removed.');

    await act(async () => {
      findButton('Done')?.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('AddProductsDialog adds at once, clears the search and offers products not in the container', async () => {
    const lager: ProductResponse = { ...SAMPLE_PRODUCTS[0]!, id: 101, name: 'Lager' };
    const onChange = vi.fn().mockResolvedValue(true);
    await renderAddDialog({
      availableProducts: [SAMPLE_PRODUCTS[0]!, lager],
      onChange,
      productSearch: 'lag',
    });
    expect(document.querySelector('[aria-label="Add Craft Pilsner"]')).toBeNull();
    expect(findButton('New product')).toBeUndefined();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="Add Lager"]')?.click();
    });
    expect(onChange).toHaveBeenCalledWith({ kind: 'added', product: lager });
    expect(document.body.textContent).toContain('Lager added.');
    expect(document.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('');
  });

  it('AddProductsDialog keeps a created product findable when adding it failed', async () => {
    const created: ProductResponse = { ...SAMPLE_PRODUCTS[0]!, id: 777, name: 'House Lager' };
    apiMocks.useCreateProduct.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue(created),
    });
    await renderAddDialog({
      availableProducts: [created],
      canCreateProduct: true,
      createProductCategories: CATEGORIES,
      createProductOrgans: ORGANS,
      createProductVatGroups: VAT_GROUPS,
      onChange: vi.fn().mockResolvedValue(false),
      productSearch: 'House',
    });
    await act(async () => {
      findButton('New product')?.click();
    });
    await act(async () => {
      setInputValue(document.querySelector<HTMLInputElement>('input[name="priceEuros"]')!, '2');
    });
    await act(async () => {
      document
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('House Lager was created, but not added.');
    expect(document.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe(
      'House Lager',
    );
    expect(document.querySelector('[aria-label="Add House Lager"]')).not.toBeNull();
  });

  it('AddProductsDialog shows loading and a retry when the container failed to load', async () => {
    const onRetry = vi.fn();
    const render = (loadFailed: boolean) =>
      act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <AddProductsDialog
              container={undefined}
              containerName="Beers"
              editor={IDLE_EDITOR}
              loadFailed={loadFailed}
              onOpenChange={vi.fn()}
              onRetry={onRetry}
              open
            />
          </I18nextProvider>,
        );
      });
    await render(false);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    await render(true);
    await act(async () => {
      findButton('Try again')?.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  function pendingRequest<T>(value: T) {
    let finish: () => void = () => undefined;
    const mutateAsync = vi.fn(
      () =>
        new Promise<T>((resolve) => {
          finish = () => resolve(value);
        }),
    );
    return { mutateAsync, finish: () => act(async () => finish()) };
  }

  const pressClose = () =>
    act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());

  const submitForm = () =>
    act(async () => {
      document
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

  it('CategoryDialog cannot be closed while it saves or deletes', async () => {
    const saving = pendingRequest(undefined);
    const deleting = pendingRequest(undefined);
    apiMocks.useCreateProductCategory.mockReturnValue({ isPending: false, mutateAsync: vi.fn() });
    apiMocks.useUpdateProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: saving.mutateAsync,
    });
    apiMocks.useDeleteProductCategory.mockReturnValue({
      isPending: false,
      mutateAsync: deleting.mutateAsync,
    });
    const onOpenChange = vi.fn();
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CategoryDialog
            canDelete
            categories={CATEGORIES}
            editingCategory={CATEGORIES[2]!}
            onOpenChange={onOpenChange}
            open
          />
        </I18nextProvider>,
      );
    });

    await submitForm();
    expect(saving.mutateAsync).toHaveBeenCalledTimes(1);
    await pressClose();
    expect(onOpenChange).not.toHaveBeenCalled();
    await saving.finish();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);

    onOpenChange.mockClear();
    await act(async () => findButton('Delete category')!.click());
    await act(async () => {
      Array.from(document.querySelectorAll('button'))
        .find((button) => button.textContent === 'Delete')!
        .click();
    });
    expect(deleting.mutateAsync).toHaveBeenCalledTimes(1);
    await pressClose();
    expect(onOpenChange).not.toHaveBeenCalled();
    await deleting.finish();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('CreateContainerDialog cannot be closed while it creates', async () => {
    const onOpenChange = vi.fn();
    const render = (isPending: boolean) => {
      apiMocks.useCreateContainer.mockReturnValue({ isPending, mutateAsync: vi.fn() });
      return act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <CreateContainerDialog
              canListProducts={false}
              onCreated={vi.fn()}
              onOpenChange={onOpenChange}
              open
              organs={ORGANS}
            />
          </I18nextProvider>,
        );
      });
    };
    await render(true);
    expect(findButton('Cancel')!.disabled).toBe(true);
    await pressClose();
    expect(onOpenChange).not.toHaveBeenCalled();
    await render(false);
    await pressClose();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  async function fillNewProduct() {
    await act(async () => {
      setInputValue(document.querySelector<HTMLInputElement>('input[name="name"]')!, 'Tripel');
      setInputValue(document.querySelector<HTMLInputElement>('input[name="priceEuros"]')!, '3.50');
    });
  }

  it('CreateProductDialog cannot be closed while it creates', async () => {
    const creating = pendingRequest({ id: 77 });
    apiMocks.useCreateProduct.mockReturnValue({
      isPending: false,
      mutateAsync: creating.mutateAsync,
    });
    const onOpenChange = vi.fn();
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <CreateProductDialog
            categories={[CATEGORIES[0]!]}
            onCreated={vi.fn()}
            onOpenChange={onOpenChange}
            open
            organs={[ORGANS[0]]}
            vatGroups={VAT_GROUPS}
          />
        </I18nextProvider>,
      );
    });
    await fillNewProduct();
    const category = document.querySelector<HTMLButtonElement>('button[aria-label="Category"]')!;
    await act(async () => {
      category.focus();
      category.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLElement>('[role="option"]')!.click());
    await submitForm();
    expect(creating.mutateAsync).toHaveBeenCalledTimes(1);
    expect(findButton('Cancel')!.disabled).toBe(true);
    await pressClose();
    expect(onOpenChange).not.toHaveBeenCalled();
    await creating.finish();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('AddProductsDialog cannot be closed or left while it creates a product', async () => {
    const creating = pendingRequest({ ...SAMPLE_PRODUCTS[0]!, id: 777, name: 'Tripel' });
    apiMocks.useCreateProduct.mockReturnValue({
      isPending: false,
      mutateAsync: creating.mutateAsync,
    });
    const onOpenChange = vi.fn();
    await renderAddDialog(
      {
        canCreateProduct: true,
        createProductCategories: CATEGORIES,
        createProductOrgans: ORGANS,
        createProductVatGroups: VAT_GROUPS,
        onChange: vi.fn().mockResolvedValue(true),
      },
      onOpenChange,
    );
    await act(async () => findButton('New product')!.click());
    await fillNewProduct();
    await submitForm();
    expect(creating.mutateAsync).toHaveBeenCalledTimes(1);
    expect(findButton('Back to products')!.disabled).toBe(true);
    await pressClose();
    expect(onOpenChange).not.toHaveBeenCalled();
    await creating.finish();
    await pressClose();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
