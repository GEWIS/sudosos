import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type BalanceResponse,
  type SellerPayoutResponse,
  type SessionUser,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import {
  SellerSettlementsDirectoryContent,
  type SellerSettlementsDirectoryContentProps,
} from '../components/SellerSettlementsDirectoryContent';
import { parseSellerSettlementsSearch } from '../hooks/seller-settlements.pure';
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
  en: { 'seller-settlements': en, ...shellLocale },
  nl: { 'seller-settlements': nl, ...shellLocale },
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

const SAMPLE_PAYOUTS: SellerPayoutResponse[] = [
  {
    id: 12,
    createdAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-06-01T08:00:00.000Z',
    requestedBy: { id: 10, firstName: 'BAC', lastName: '' },
    amount: { amount: 14550, currency: 'EUR', precision: 2 },
    startDate: '2026-04-30T22:00:00.000Z',
    endDate: '2026-05-31T22:00:00.000Z',
    reference: 'Payout May 2026',
    reversedAt: null,
  },
  {
    id: 11,
    createdAt: '2026-10-15T09:00:00.000Z',
    updatedAt: '2026-10-15T09:00:00.000Z',
    requestedBy: { id: 11, firstName: 'I.V.V.', lastName: '' },
    amount: { amount: 6800, currency: 'EUR', precision: 2 },
    startDate: '2026-10-13T22:00:00.000Z',
    endDate: '2026-10-14T22:00:00.000Z',
    reference: 'Sales I.V.V Borrel October',
    reversedAt: '2026-10-16T10:00:00.000Z',
  },
];

const READY_ORGANS: BalanceResponse[] = [
  {
    id: 10,
    firstName: 'BAC',
    lastName: '',
    type: 'ORGAN',
    active: true,
    deleted: false,
    date: '2026-06-01T00:00:00.000Z',
    nrFines: 0,
    amount: { amount: 14550, currency: 'EUR', precision: 2 },
  },
  {
    id: 14,
    firstName: 'Old Committee',
    lastName: '',
    type: 'ORGAN',
    active: false,
    deleted: false,
    date: '2026-06-01T00:00:00.000Z',
    nrFines: 0,
    amount: { amount: 1900, currency: 'EUR', precision: 2 },
  },
];

const TRAIL = [{ label: 'Seller settlements', to: '/seller-settlements' }];

interface RoutedDirectoryProps extends SellerSettlementsDirectoryContentProps {
  shellFrame?: boolean;
  maintenanceActive?: boolean;
}

function RoutedDirectory({
  shellFrame = false,
  maintenanceActive = false,
  ...props
}: RoutedDirectoryProps) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const directory = <SellerSettlementsDirectoryContent {...props} />;
  const rootRoute = createRootRoute({ component: Outlet });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () =>
      shellFrame ? (
        <BackofficeShellFrame
          access={SHELL_ACCESS}
          currentPathname="/seller-settlements"
          maintenanceActive={maintenanceActive}
          navItems={[]}
          onRetryHydration={() => {}}
          onSignOut={() => {}}
          user={SHELL_USER}
          view="ready"
        >
          {directory}
        </BackofficeShellFrame>
      ) : (
        directory
      ),
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements/$settlementId',
    component: () => <div />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([dirRoute, detailRoute]),
    history: createMemoryHistory({ initialEntries: ['/seller-settlements'] }),
  });

  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

const baseArgs: SellerSettlementsDirectoryContentProps = {
  state: 'ready',
  search: parseSellerSettlementsSearch({}),
  payouts: SAMPLE_PAYOUTS,
  totalCount: SAMPLE_PAYOUTS.length,
  canCreate: true,
  canShowReadyTab: true,
  isOrganScoped: false,
  readyOrgans: READY_ORGANS,
  readyLoading: false,
  trail: TRAIL,
  onTabChange: () => {},
  onSearchChange: () => {},
  onClearFilters: () => {},
  onRetry: () => {},
  onSelectPayout: () => {},
  onNewSettlement: () => {},
  onSettleOrgan: () => {},
};

const meta: Meta<typeof RoutedDirectory> = {
  title: 'Backoffice/SellerSettlements/Directory',
  component: RoutedDirectory,
  args: baseArgs,
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('SDS-SP-0012')).toBeVisible();
    await expect(await canvas.findByText('Payout May 2026')).toBeVisible();
  },
};

export const ReadyToSettleTab: Story = {
  args: {
    search: parseSellerSettlementsSearch({ tab: 'ready' }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Old Committee')).toBeVisible();
  },
};

export const Loading: Story = {
  args: {
    state: 'loading',
    payouts: [],
    totalCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('seller-settlements-directory-card')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(
      await canvas.findByTestId('seller-settlements-directory-card-loading'),
    ).toBeVisible();
  },
};

export const Empty: Story = {
  args: {
    state: 'ready',
    payouts: [],
    totalCount: 0,
  },
};

export const OrganScopedSeller: Story = {
  args: {
    canCreate: false,
    canShowReadyTab: false,
    isOrganScoped: true,
    payouts: [SAMPLE_PAYOUTS[0]!],
    totalCount: 1,
  },
};

export const Failed: Story = {
  args: {
    state: 'failed',
    payouts: [],
    totalCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not load seller settlements',
    );
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible();
  },
};

export const NoAccess: Story = {
  args: {
    state: 'noAccess',
    payouts: [],
    totalCount: 0,
  },
};

const MANY_PAYOUTS: SellerPayoutResponse[] = Array.from({ length: 50 }, (_, index) => ({
  ...SAMPLE_PAYOUTS[index % SAMPLE_PAYOUTS.length]!,
  id: index + 1,
}));

const MANY_READY_ORGANS: BalanceResponse[] = Array.from({ length: 50 }, (_, index) => ({
  ...READY_ORGANS[0]!,
  id: index + 1,
  firstName: `Organ ${String(index + 1).padStart(2, '0')}`,
}));

async function expectTableScrollsInsideShell(card: HTMLElement) {
  const doc = document.documentElement;
  await expect(doc.scrollHeight).toBe(doc.clientHeight);
  await expect(doc.scrollWidth).toBe(doc.clientWidth);
  const body = card.querySelector('.overflow-auto');
  await expect(body).not.toBeNull();
  await expect(body!.scrollHeight).toBeGreaterThan(body!.clientHeight);
}

export const FullHdShellFit: Story = {
  globals: { viewport: { value: 'fullHd' } },
  parameters: { layout: 'fullscreen' },
  args: { shellFrame: true, payouts: MANY_PAYOUTS, totalCount: MANY_PAYOUTS.length },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'SDS-SP-0001' })).toBeVisible();
    await expectTableScrollsInsideShell(canvas.getByTestId('seller-settlements-directory-card'));
  },
};

export const DesktopShellFitWithMaintenanceBanner: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: {
    shellFrame: true,
    maintenanceActive: true,
    payouts: MANY_PAYOUTS,
    totalCount: MANY_PAYOUTS.length,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'SDS-SP-0001' })).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('SudoSOS is in maintenance');
    await expectTableScrollsInsideShell(canvas.getByTestId('seller-settlements-directory-card'));
  },
};

export const DesktopReadyToSettleShellFit: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: {
    shellFrame: true,
    search: parseSellerSettlementsSearch({ tab: 'ready' }),
    readyOrgans: MANY_READY_ORGANS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Organ 01')).toBeVisible();
    await expectTableScrollsInsideShell(canvas.getByTestId('seller-settlements-ready-card'));
  },
};
