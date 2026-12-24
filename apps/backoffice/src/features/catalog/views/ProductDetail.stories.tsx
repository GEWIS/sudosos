import type {
  ProductCategoryResponse,
  ProductResponse,
  VatGroupResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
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
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  ProductDetailContent,
  type ProductDetailContentProps,
} from '../components/ProductDetailContent';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

const PRODUCT: ProductResponse = {
  id: 1,
  name: 'Craft Pilsner',
  revision: 2,
  priceInclVat: { amount: 250, currency: 'EUR', precision: 2 },
  priceExclVat: { amount: 207, currency: 'EUR', precision: 2 },
  vat: { id: 2, percentage: 21, hidden: false },
  category: { id: 2, name: 'Beer' },
  owner: { id: 10, firstName: 'BAC', lastName: '' },
  image: null,
  alcoholPercentage: 5.2,
  featured: true,
  preferred: false,
  priceList: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-19T12:00:00.000Z',
};

const VAT_GROUPS: readonly VatGroupResponse[] = [
  { id: 1, name: 'Low', percentage: 9, hidden: false, deleted: false },
  { id: 2, name: 'High', percentage: 21, hidden: false, deleted: false },
];

const CATEGORIES: readonly ProductCategoryResponse[] = [
  { id: 1, name: 'Alcohol' },
  { id: 2, name: 'Beer', parent: { id: 1, name: 'Alcohol' } },
];

function StoryRouter({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const catalog = createRoute({
      getParentRoute: () => root,
      path: '/catalog',
      component: () => <>{children}</>,
    });
    const detail = createRoute({
      getParentRoute: () => root,
      path: '/catalog/products/$productId',
      component: () => <>{children}</>,
    });
    const user = createRoute({
      getParentRoute: () => root,
      path: '/users/$userId',
      component: () => <>{children}</>,
    });
    return createRouter({
      routeTree: root.addChildren([catalog, detail, user]),
      history: createMemoryHistory({ initialEntries: ['/catalog/products/1'] }),
    });
  });

  return (
    <I18nextProvider i18n={i18n}>
      <div className="mx-auto max-w-6xl p-6">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}

const onRetry = fn();

const defaultArgs: ProductDetailContentProps = {
  state: 'loaded',
  product: PRODUCT,
  categories: CATEGORIES,
  vatGroups: VAT_GROUPS,
  canEdit: true,
  canDelete: true,
  canListCategories: true,
  canOpenUsers: true,
  lockedOrganName: null,
  isSaving: false,
  isDeleting: false,
  isUploadingImage: false,
  isRemovingImage: false,
  onSave: async () => PRODUCT,
  onDelete: async () => undefined,
  onUploadImage: async () => undefined,
  onRemoveImage: async () => undefined,
  onRetry,
};

function StabilityHarness(args: ProductDetailContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="space-y-4">
      <button data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load product
      </button>
      <ProductDetailContent
        {...args}
        product={loaded ? PRODUCT : undefined}
        state={loaded ? 'loaded' : 'loading'}
      />
    </div>
  );
}

const meta: Meta<typeof ProductDetailContent> = {
  title: 'Backoffice/Catalog/ProductDetail',
  component: ProductDetailContent,
  decorators: [
    (Story) => (
      <StoryRouter>
        <Story />
      </StoryRouter>
    ),
  ],
  args: defaultArgs,
  beforeEach: async () => {
    onRetry.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof ProductDetailContent>;

export const Loading: Story = {
  args: { state: 'loading', product: undefined },
};

export const EmptyNotFound: Story = {
  args: { state: 'not-found', product: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Product not found')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', product: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Craft Pilsner', level: 1 })).toBeVisible();
    await expect(canvas.getByText('18+')).toBeVisible();
    await expect(canvas.getByLabelText('Upload image')).toHaveAccessibleDescription(/1:1 square/);
    await expect(canvas.getByRole('button', { name: 'Delete product' })).toBeVisible();
    await expect(canvas.queryByRole('heading', { name: 'Summary' })).toBeNull();
  },
};

export const WithImage: Story = {
  args: { product: { ...PRODUCT, image: 'pilsner.png' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Replace image')).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Remove image' })).toBeVisible();
  },
};

export const UploadingImage: Story = {
  args: { isUploadingImage: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Uploading...')).toBeDisabled();
  },
};

export const ReadOnlyLocked: Story = {
  args: {
    product: { ...PRODUCT, alcoholPercentage: 0 },
    canEdit: false,
    canDelete: false,
    canListCategories: false,
    lockedOrganName: 'BAC',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Craft Pilsner', level: 1 })).toBeVisible();
    await expect(canvas.queryByText('18+')).toBeNull();
    await expect(canvas.getByText(/Catalog self-service is disabled for BAC/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Save changes' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Delete product' })).toBeNull();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const frameBefore = canvas.getByTestId('catalog-product-detail').getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(
      await canvas.findByRole('heading', { name: 'Craft Pilsner', level: 1 }),
    ).toBeVisible();

    const frameAfter = canvas.getByTestId('catalog-product-detail').getBoundingClientRect();
    await expect(frameAfter.left).toBeCloseTo(frameBefore.left, 0);
    await expect(frameAfter.width).toBeCloseTo(frameBefore.width, 0);
  },
};
