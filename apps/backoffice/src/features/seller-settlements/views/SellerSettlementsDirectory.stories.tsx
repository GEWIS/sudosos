import type { Meta, StoryObj } from '@storybook/react-vite';
import type { BalanceResponse, SellerPayoutResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import {
  SellerSettlementsDirectoryContent,
  type SellerSettlementsDirectoryContentProps,
} from '../components/SellerSettlementsDirectoryContent';
import { parseSellerSettlementsSearch } from '../hooks/seller-settlements.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({
  en: { 'seller-settlements': en },
  nl: { 'seller-settlements': nl },
});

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

function RoutedDirectory(props: SellerSettlementsDirectoryContentProps) {
  const rootRoute = createRootRoute({ component: Outlet });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () => <SellerSettlementsDirectoryContent {...props} />,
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
      <RouterProvider router={router} />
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
    await expect(await canvas.findByTestId('seller-settlements-loading-table')).toBeVisible();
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
};

export const NoAccess: Story = {
  args: {
    state: 'noAccess',
    payouts: [],
    totalCount: 0,
  },
};
