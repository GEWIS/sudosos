import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type ContainerResponse,
  type ProductCategoryResponse,
  type ProductResponse,
  type SessionUser,
  type VatGroupResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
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
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import {
  CatalogWorkspaceContent,
  type CatalogWorkspaceContentProps,
} from '../components/CatalogWorkspaceContent';
import { parseCatalogSearch } from '../hooks/catalog.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const shellLocale = {
  shell: {
    title: 'Backoffice',
    goToWallet: 'Go to Wallet',
    nav: {
      label: 'Backoffice navigation',
      open: 'Open navigation',
      close: 'Close navigation',
      drawerTitle: 'Navigation',
      drawerDescription: 'Navigate between backoffice sections.',
      overview: 'Overview',
    },
  },
};

const i18n = createSudososI18n(authLocales, {
  en: { catalog: en, ...shellLocale },
  nl: { catalog: nl, ...shellLocale },
});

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

const VAT_GROUPS: readonly VatGroupResponse[] = [
  { id: 1, name: 'Low', percentage: 9, hidden: false, deleted: false },
  { id: 2, name: 'High', percentage: 21, hidden: false, deleted: false },
];

const CATEGORIES: readonly ProductCategoryResponse[] = [
  { id: 1, name: 'Alcohol' },
  { id: 2, name: 'Beer', parent: { id: 1, name: 'Alcohol' } },
  { id: 3, name: 'Dark beers', parent: { id: 2, name: 'Beer' } },
  { id: 4, name: 'Soft drinks' },
];

const ORGANS = [
  { id: 10, name: 'BAC', productSelfService: true },
  { id: 11, name: 'Cie', productSelfService: false },
] as const;

const SAMPLE_PRODUCTS: readonly ProductResponse[] = [
  {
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
  },
  {
    id: 2,
    name: 'Cola',
    revision: 1,
    priceInclVat: { amount: 120, currency: 'EUR', precision: 2 },
    priceExclVat: { amount: 110, currency: 'EUR', precision: 2 },
    vat: { id: 1, percentage: 9, hidden: false },
    category: { id: 4, name: 'Soft drinks' },
    owner: { id: 11, firstName: 'Cie', lastName: '' },
    image: null,
    alcoholPercentage: 0,
    featured: false,
    preferred: true,
    priceList: false,
  },
];

const SAMPLE_CONTAINERS: readonly ContainerResponse[] = [
  {
    id: 1,
    name: 'Bar Drinks',
    revision: 2,
    public: true,
    owner: { id: 10, firstName: 'BAC', lastName: '' },
    updatedAt: '2026-12-19T12:00:00.000Z',
  },
  {
    id: 2,
    name: 'Private Stash',
    revision: 1,
    public: false,
    owner: { id: 11, firstName: 'Cie', lastName: '' },
    updatedAt: '2026-12-18T12:00:00.000Z',
  },
];

function StoryRouter({
  children,
  shellFrame = false,
  maintenanceActive = false,
}: {
  children: ReactNode;
  shellFrame?: boolean;
  maintenanceActive?: boolean;
}) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const content = shellFrame ? (
      <BackofficeShellFrame
        access={SHELL_ACCESS}
        currentPathname="/catalog"
        maintenanceActive={maintenanceActive}
        navItems={[]}
        onRetryHydration={() => {}}
        onSignOut={() => {}}
        user={SHELL_USER}
        view="ready"
      >
        {children}
      </BackofficeShellFrame>
    ) : (
      <>{children}</>
    );
    const root = createRootRoute({ component: () => <Outlet /> });
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => content,
    });
    const catalog = createRoute({
      getParentRoute: () => root,
      path: '/catalog',
      component: () => content,
    });
    const product = createRoute({
      getParentRoute: () => root,
      path: '/catalog/products/$productId',
      component: () => content,
    });
    const container = createRoute({
      getParentRoute: () => root,
      path: '/catalog/containers/$containerId',
      component: () => content,
    });
    return createRouter({
      routeTree: root.addChildren([index, catalog, product, container]),
      history: createMemoryHistory({ initialEntries: ['/catalog'] }),
    });
  });

  if (shellFrame) {
    return (
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider queryClient={queryClient}>
          <div className="min-h-dvh bg-background text-foreground">
            <RouterProvider router={router} />
          </div>
        </SudososApiProvider>
      </I18nextProvider>
    );
  }

  return (
    <I18nextProvider i18n={i18n}>
      <div className="mx-auto flex max-w-[90rem] flex-col p-6 lg:h-dvh lg:min-h-[45rem]">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}

const onTabChange = fn();
const onSearchChange = fn();
const onClearFilters = fn();
const onRetryProducts = fn();
const onRetryContainers = fn();
const onRetryCategories = fn();
const onAddProducts = fn();
const onOpenCreateProduct = fn();
const onOpenCreateContainer = fn();
const onOpenCreateCategory = fn();
const onOpenEditCategory = fn();
const onSelectProduct = fn();
const onSelectContainer = fn();

const defaultArgs: CatalogWorkspaceContentProps = {
  availableTabs: ['containers', 'products', 'categories'],
  activeTab: 'products',
  search: parseCatalogSearch({ tab: 'products' }),
  selfServiceNotice: null,
  canCreateProduct: true,
  canCreateContainer: true,
  canCreateCategory: true,
  canUpdateCategory: true,
  showOwnerFilter: true,
  showCategoryFilter: true,
  organs: ORGANS,
  categories: CATEGORIES,
  vatGroups: VAT_GROUPS,
  productsState: 'loaded',
  products: SAMPLE_PRODUCTS,
  productsTotal: SAMPLE_PRODUCTS.length,
  containersState: 'loaded',
  containers: SAMPLE_CONTAINERS,
  containersTotal: SAMPLE_CONTAINERS.length,
  categoriesState: 'loaded',
  onTabChange,
  onSearchChange,
  onClearFilters,
  onRetryProducts,
  onRetryContainers,
  onRetryCategories,
  canAddProducts: () => true,
  onAddProducts,
  onOpenCreateProduct,
  onOpenCreateContainer,
  onOpenCreateCategory,
  onOpenEditCategory,
  onSelectProduct,
  onSelectContainer,
};

function StabilitySwapHarness(args: CatalogWorkspaceContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded(true)}
        type="button"
      >
        Load data
      </button>
      <CatalogWorkspaceContent
        {...args}
        products={loaded ? SAMPLE_PRODUCTS : []}
        productsState={loaded ? 'loaded' : 'loading'}
        productsTotal={loaded ? SAMPLE_PRODUCTS.length : 0}
      />
    </div>
  );
}

const meta: Meta<typeof CatalogWorkspaceContent> = {
  title: 'Backoffice/Catalog/CatalogWorkspace',
  component: CatalogWorkspaceContent,
  decorators: [
    (Story, context) => (
      <StoryRouter
        maintenanceActive={Boolean(context.parameters.maintenanceActive)}
        shellFrame={Boolean(context.parameters.shellFrame)}
      >
        <Story />
      </StoryRouter>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onTabChange.mockClear();
    onSearchChange.mockClear();
    onClearFilters.mockClear();
    onRetryProducts.mockClear();
    onRetryContainers.mockClear();
    onRetryCategories.mockClear();
    onSelectProduct.mockClear();
    onSelectContainer.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof CatalogWorkspaceContent>;

export const Loading: Story = {
  args: { productsState: 'loading', products: [], productsTotal: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Catalog', level: 1 })).toBeVisible();
    await expect(canvas.getByTestId('catalog-products-card')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(canvas.getByTestId('catalog-products-card-loading')).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Name' })).toBeVisible();
  },
};

export const Empty: Story = {
  args: { productsState: 'loaded', products: [], productsTotal: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No products yet')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { productsState: 'error', products: [], productsTotal: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load products');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetryProducts).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Craft Pilsner' })).toBeVisible();
    await expect(canvas.getByText('18+')).toBeVisible();
    await expect(canvas.getByText('Featured / Price list')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Cola' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'New product' })).toBeVisible();
  },
};

export const SelfServiceEditable: Story = {
  args: {
    selfServiceNotice: { kind: 'editable', organNames: ['BAC'] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('catalog-self-service-status')).toHaveTextContent(
      'You can manage catalog items for: BAC',
    );
  },
};

export const SelfServiceLocked: Story = {
  args: {
    selfServiceNotice: { kind: 'locked' },
    canCreateProduct: false,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Catalog self-service is not enabled for your organ',
    );
  },
};

export const ContainersTab: Story = {
  args: { activeTab: 'containers', search: parseCatalogSearch({ tab: 'containers' }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Bar Drinks' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Private Stash' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'New container' })).toBeVisible();
  },
};

export const CategoriesTreeTab: Story = {
  args: { activeTab: 'categories', search: parseCatalogSearch({ tab: 'categories' }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Soft drinks')).toBeVisible();
    await expect(canvas.getByText('Dark beers')).toBeVisible();
    await expect(canvas.getAllByText('Alcohol')).toHaveLength(2);
    await expect(canvas.getByRole('button', { name: 'New category' })).toBeVisible();
  },
};

export const CategoriesFilteredTab: Story = {
  args: {
    activeTab: 'categories',
    search: parseCatalogSearch({ tab: 'categories', q: 'Dark' }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Dark beers')).toBeVisible();
    await expect(canvas.getByText('Alcohol / Beer')).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('catalog-products-card-loading')).toBeVisible();

    const headingBefore = canvas
      .getByRole('heading', { name: 'Catalog', level: 1 })
      .getBoundingClientRect();
    const filtersBefore = canvas.getByTestId('catalog-products-filters').getBoundingClientRect();
    const cardBefore = canvas.getByTestId('catalog-products-card').getBoundingClientRect();
    const bodyBefore = canvas
      .getByTestId('catalog-products-card')
      .querySelector<HTMLElement>('.min-h-64')!
      .getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'Craft Pilsner' })).toBeVisible();

    const headingAfter = canvas
      .getByRole('heading', { name: 'Catalog', level: 1 })
      .getBoundingClientRect();
    const filtersAfter = canvas.getByTestId('catalog-products-filters').getBoundingClientRect();
    const cardAfter = canvas.getByTestId('catalog-products-card').getBoundingClientRect();
    const bodyAfter = canvas
      .getByTestId('catalog-products-card')
      .querySelector<HTMLElement>('.min-h-64')!
      .getBoundingClientRect();

    await expect(headingAfter.left).toBeCloseTo(headingBefore.left, 0);
    await expect(headingAfter.top).toBeCloseTo(headingBefore.top, 0);
    await expect(headingAfter.height).toBeCloseTo(headingBefore.height, 0);
    await expect(filtersAfter.left).toBeCloseTo(filtersBefore.left, 0);
    await expect(filtersAfter.top).toBeCloseTo(filtersBefore.top, 0);
    await expect(filtersAfter.width).toBeCloseTo(filtersBefore.width, 0);
    await expect(filtersAfter.height).toBeCloseTo(filtersBefore.height, 0);
    await expect(cardAfter.left).toBeCloseTo(cardBefore.left, 0);
    await expect(cardAfter.top).toBeCloseTo(cardBefore.top, 0);
    await expect(cardAfter.width).toBeCloseTo(cardBefore.width, 0);
    await expect(cardAfter.height).toBeCloseTo(cardBefore.height, 0);
    await expect(bodyAfter.top).toBeCloseTo(bodyBefore.top, 0);
    await expect(bodyAfter.width).toBeCloseTo(bodyBefore.width, 0);
    await expect(bodyAfter.height).toBeCloseTo(bodyBefore.height, 0);
  },
};

const MANY_PRODUCTS: readonly ProductResponse[] = Array.from({ length: 25 }, (_, index) => ({
  ...SAMPLE_PRODUCTS[index % SAMPLE_PRODUCTS.length]!,
  id: index + 1,
  name: `Catalog Product ${index + 1}`,
}));

export const FullHdShellFit: Story = {
  globals: { viewport: { value: 'fullHd' } },
  parameters: { shellFrame: true },
  args: {
    products: MANY_PRODUCTS,
    productsTotal: MANY_PRODUCTS.length,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Catalog Product 1' })).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas
      .getByTestId('catalog-products-card')
      .querySelector<HTMLElement>('.overflow-auto')!;
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  },
};

export const DesktopShellFitWithMaintenanceBanner: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { shellFrame: true, maintenanceActive: true },
  args: {
    products: MANY_PRODUCTS,
    productsTotal: MANY_PRODUCTS.length,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Catalog Product 1' })).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('SudoSOS is in maintenance');
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas
      .getByTestId('catalog-products-card')
      .querySelector<HTMLElement>('.overflow-auto')!;
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  },
};

function ContainersStabilityHarness(args: CatalogWorkspaceContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Load containers
      </button>
      <CatalogWorkspaceContent
        {...args}
        containers={loaded ? SAMPLE_CONTAINERS : []}
        containersState={loaded ? 'loaded' : 'loading'}
      />
    </>
  );
}

export const ContainersOnPhone: Story = {
  args: { activeTab: 'containers', search: parseCatalogSearch({ tab: 'containers' }) },
  globals: { viewport: { value: 'mobile1' } },
  render: (args) => <ContainersStabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    onAddProducts.mockClear();
    const canvas = within(canvasElement);
    const rowHeight = () =>
      canvasElement.querySelector('tbody tr')!.getBoundingClientRect().height;
    await canvas.findByTestId('catalog-containers-card-loading');
    const loadingHeight = rowHeight();
    await userEvent.click(canvas.getByRole('button', { name: 'Load containers' }));
    const add = await canvas.findByRole('button', { name: 'Add product to Bar Drinks' });
    await expect(Math.abs(rowHeight() - loadingHeight)).toBeLessThanOrEqual(1);
    await userEvent.click(add);
    await expect(onAddProducts).toHaveBeenCalledWith(SAMPLE_CONTAINERS[0]);
    await expect(onSelectContainer).not.toHaveBeenCalled();
  },
};
