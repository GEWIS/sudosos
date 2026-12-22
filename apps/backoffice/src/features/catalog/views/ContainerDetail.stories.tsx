import type { ContainerWithProductsResponse, ProductResponse } from '@sudosos/api';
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
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  ContainerDetailContent,
  type ContainerDetailContentProps,
} from '../components/ContainerDetailContent';
import { IDLE_EDITOR, useFakeContainerEditor } from './editor-support';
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
};

const SECOND_PRODUCT: ProductResponse = {
  id: 2,
  name: 'Orange Soda',
  revision: 1,
  priceInclVat: { amount: 150, currency: 'EUR', precision: 2 },
  priceExclVat: { amount: 138, currency: 'EUR', precision: 2 },
  vat: { id: 1, percentage: 9, hidden: false },
  category: { id: 3, name: 'Soft drinks' },
  owner: { id: 11, firstName: 'Board', lastName: '' },
  image: null,
  alcoholPercentage: 0,
  featured: false,
  preferred: false,
  priceList: true,
};

const CONTAINER: ContainerWithProductsResponse = {
  id: 5,
  name: 'Joint Borrel',
  revision: 2,
  public: true,
  owner: { id: 10, firstName: 'BAC', lastName: '' },
  products: [PRODUCT],
};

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
      path: '/catalog/containers/$containerId',
      component: () => <>{children}</>,
    });
    const product = createRoute({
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
      routeTree: root.addChildren([catalog, detail, product, user]),
      history: createMemoryHistory({ initialEntries: ['/catalog/containers/5'] }),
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

const defaultArgs: ContainerDetailContentProps = {
  state: 'loaded',
  container: CONTAINER,
  productsEditor: { ...IDLE_EDITOR, availableProducts: [PRODUCT, SECOND_PRODUCT] },
  canEdit: true,
  canDelete: true,
  canListProducts: true,
  canOpenUsers: true,
  lockedOrganName: null,
  isSaving: false,
  isDeleting: false,
  onSave: async () => CONTAINER,
  onDelete: async () => undefined,
  onRetry,
};

function EditableContainer(args: ContainerDetailContentProps) {
  const { editor, products } = useFakeContainerEditor(
    args.productsEditor,
    args.container?.products ?? [],
  );
  return (
    <ContainerDetailContent
      {...args}
      container={args.container ? { ...args.container, products } : undefined}
      productsEditor={editor}
    />
  );
}

function StabilityHarness(args: ContainerDetailContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="space-y-4">
      <button data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load container
      </button>
      <ContainerDetailContent
        {...args}
        container={loaded ? CONTAINER : undefined}
        state={loaded ? 'loaded' : 'loading'}
      />
    </div>
  );
}

const meta: Meta<typeof ContainerDetailContent> = {
  title: 'Backoffice/Catalog/ContainerDetail',
  component: ContainerDetailContent,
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
type Story = StoryObj<typeof ContainerDetailContent>;

export const Loading: Story = {
  args: { state: 'loading', container: undefined },
};

export const EmptyNotFound: Story = {
  args: { state: 'not-found', container: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Container not found')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', container: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  render: (args) => <EditableContainer {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Joint Borrel', level: 1 })).toBeVisible();
    await expect(canvas.getByText(/credited to BAC/)).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Add product' }));
    const dialog = await within(document.body).findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Orange Soda')).toBeVisible());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add Orange Soda' }));
    await expect(await within(dialog).findByText('Orange Soda added.')).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull());
    await expect(canvas.getByText('Orange Soda')).toBeVisible();
  },
};

export const RemovedWithUndo: Story = {
  render: (args) => <EditableContainer {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Remove Craft Pilsner' }));
    await expect(await canvas.findByText('Craft Pilsner removed.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }));
    await expect(await canvas.findByRole('link', { name: 'Craft Pilsner' })).toBeVisible();
  },
};

export const ChangeFailed: Story = {
  args: {
    productsEditor: { ...IDLE_EDITOR, failedChange: { kind: 'removed', product: PRODUCT } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Could not remove Craft Pilsner. Try again.'),
    ).toBeVisible();
  },
};

export const EmptyProducts: Story = {
  args: {
    container: { ...CONTAINER, public: false, products: [] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No products assigned to this container yet.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Add product' })).toBeVisible();
  },
};

export const ReadOnlyLocked: Story = {
  args: {
    canEdit: false,
    canDelete: false,
    lockedOrganName: 'BAC',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Catalog self-service is disabled for BAC/)).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const frameBefore = canvas.getByTestId('catalog-container-detail').getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(
      await canvas.findByRole('heading', { name: 'Joint Borrel', level: 1 }),
    ).toBeVisible();

    const frameAfter = canvas.getByTestId('catalog-container-detail').getBoundingClientRect();
    await expect(frameAfter.left).toBeCloseTo(frameBefore.left, 0);
    await expect(frameAfter.width).toBeCloseTo(frameBefore.width, 0);
  },
};
