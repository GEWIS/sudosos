import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type SessionUser,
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
  BannersContent,
  type BannersContentProps,
} from '../components/BannersContent';
import { parseBannerListSearch } from '../hooks/banners.pure';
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
  en: { operations: en, ...shellLocale },
  nl: { operations: nl, ...shellLocale },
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

function BannersShellStory({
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
        currentPathname="/operations/banners"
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
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => content });
    const splat = createRoute({ getParentRoute: () => root, path: '$', component: () => content });
    return createRouter({
      routeTree: root.addChildren([home, splat]),
      history: createMemoryHistory({ initialEntries: ['/operations/banners'] }),
    });
  });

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

const banners: BannersContentProps['banners'] = [
  {
    id: 1,
    name: 'Lunch deal',
    image: 'current.png',
    duration: 10,
    active: true,
    startDate: '2020-01-01T10:00:00.000Z',
    endDate: '2099-01-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 2,
    name: 'Summer announcement',
    duration: 15,
    active: false,
    startDate: '2099-06-01T10:00:00.000Z',
    endDate: '2099-07-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 3,
    name: 'Old promo',
    duration: 20,
    active: true,
    startDate: '2020-01-01T10:00:00.000Z',
    endDate: '2020-02-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
];

const onSearchChange = fn();
const onPageChange = fn();
const onRetry = fn();
const onCreate = fn();
const onEdit = fn();
const onDelete = fn();
const onEnlarge = fn();

function StabilitySwapHarness(props: BannersContentProps) {
  const [loaded, setLoaded] = useState(false);

  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded((value) => !value)}
        type="button"
      >
        Toggle loaded state
      </button>
      <BannersContent
        {...props}
        banners={loaded ? banners : []}
        pagination={loaded ? { take: 25, skip: 0, count: banners.length } : undefined}
        state={loaded ? 'loaded' : 'loading'}
      />
    </div>
  );
}

const defaultArgs: BannersContentProps = {
  state: 'loaded',
  banners,
  pagination: { take: 25, skip: 0, count: banners.length },
  fetching: false,
  error: null,
  search: parseBannerListSearch({}),
  onSearchChange,
  onPageChange,
  onRetry,
  onCreate,
  onEdit,
  onDelete,
  onEnlarge,
  canCreate: true,
  canEdit: true,
  canDelete: true,
};

const meta: Meta<typeof BannersContent> = {
  title: 'Backoffice/Operations/Banners',
  component: BannersContent,
  decorators: [
    (Story, context) =>
      context.parameters.shellFrame ? (
        <BannersShellStory maintenanceActive={Boolean(context.parameters.maintenanceActive)}>
          <Story />
        </BannersShellStory>
      ) : (
        <I18nextProvider i18n={i18n}>
          <div className="mx-auto flex max-w-[90rem] flex-col p-6 lg:h-dvh lg:min-h-[45rem]">
            <Story />
          </div>
        </I18nextProvider>
      ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onSearchChange.mockClear();
    onPageChange.mockClear();
    onRetry.mockClear();
    onCreate.mockClear();
    onEdit.mockClear();
    onDelete.mockClear();
    onEnlarge.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof BannersContent>;

export const Loading: Story = {
  args: { state: 'loading', banners: [], pagination: undefined, fetching: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Banners', level: 1 })).toBeInTheDocument();
    await expect(canvasElement.querySelector('table[aria-busy="true"]')).not.toBeNull();
    await expect(canvas.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'New banner' })).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { banners: [], pagination: { take: 25, skip: 0, count: 0 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No banners match these filters.')).toBeInTheDocument();
  },
};

export const Failed: Story = {
  args: { state: 'error', banners: [], pagination: undefined, error: 'Request failed with status 503' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load banners.');
    await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const FailedWithoutDetail: Story = {
  args: { state: 'error', banners: [], pagination: undefined, error: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load banners.');
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Lunch deal')).toBeInTheDocument();
    await expect(canvas.getByText('Visible in POS')).toBeInTheDocument();
    await expect(canvas.getByRole('cell', { name: 'Old promo' })).toBeInTheDocument();
    await expect(canvas.getByText('Scheduled')).toBeInTheDocument();
    await expect(canvas.getByText('10s')).toBeInTheDocument();
    await userEvent.click(canvas.getAllByRole('button', { name: 'Edit' })[0]!);
    await expect(onEdit).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Enlarge Lunch deal' }));
    await expect(onEnlarge).toHaveBeenCalledTimes(1);
  },
};

export const Stale: Story = {
  args: { fetching: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Refreshing banners...')).toBeInTheDocument();
    await expect(canvas.getByText('Lunch deal')).toBeInTheDocument();
  },
};

export const ReadOnly: Story = {
  args: { canCreate: false, canEdit: false, canDelete: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'New banner' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Edit' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Delete' })).toBeNull();
    await expect(canvas.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
  },
};

export const DeleteOnly: Story = {
  args: { canCreate: false, canEdit: false, canDelete: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Edit' })).toBeNull();
    await expect(canvas.getAllByRole('button', { name: 'Delete' })).toHaveLength(3);
  },
};

export const EditOnly: Story = {
  args: { canCreate: false, canEdit: true, canDelete: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Delete' })).toBeNull();
    await expect(canvas.getAllByRole('button', { name: 'Edit' })).toHaveLength(3);
  },
};

export const InvalidDatesAndMissingImage: Story = {
  args: {
    banners: [
      ...banners,
      {
        id: 4,
        name: 'Broken dates',
        duration: 5,
        active: false,
        startDate: 'not-a-date',
        endDate: 'also-not-a-date',
        createdAt: '2026-01-01T10:00:00.000Z',
        updatedAt: '2026-01-01T10:00:00.000Z',
      },
    ],
    pagination: { take: 25, skip: 0, count: banners.length + 1 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('not-a-date')).toBeInTheDocument();
    await expect(canvas.getByText('Unknown')).toBeInTheDocument();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelector('table[aria-busy="true"]')).not.toBeNull();

    const headingBefore = canvas.getByRole('heading', { name: 'Banners', level: 1 }).getBoundingClientRect();
    const filtersBefore = canvas.getByTestId('banners-filters-card').getBoundingClientRect();
    const cardBefore = canvas.getByTestId('banners-table-card').getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getByText('Lunch deal')).toBeVisible();

    const headingAfter = canvas.getByRole('heading', { name: 'Banners', level: 1 }).getBoundingClientRect();
    const filtersAfter = canvas.getByTestId('banners-filters-card').getBoundingClientRect();
    const cardAfter = canvas.getByTestId('banners-table-card').getBoundingClientRect();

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
  },
};

const MANY_BANNERS: BannersContentProps['banners'] = Array.from({ length: 25 }, (_, index) => ({
  ...banners[index % banners.length]!,
  id: index + 1,
  name: `Banner Campaign ${index + 1}`,
  image: undefined,
}));

export const FullHdShellFit: Story = {
  globals: { viewport: { value: 'fullHd' } },
  parameters: { shellFrame: true },
  args: {
    banners: MANY_BANNERS,
    pagination: { take: 25, skip: 0, count: MANY_BANNERS.length },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Banner Campaign 1')).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas.getByTestId('banners-table-card').querySelector('.overflow-auto');
    await expect(body).not.toBeNull();
    await expect(body!.scrollHeight).toBeGreaterThan(body!.clientHeight);
  },
};

export const DesktopShellFitWithMaintenanceBanner: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { shellFrame: true, maintenanceActive: true },
  args: {
    banners: MANY_BANNERS,
    pagination: { take: 25, skip: 0, count: MANY_BANNERS.length },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Banner Campaign 1')).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('SudoSOS is in maintenance');
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
  },
};
