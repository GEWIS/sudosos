import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PdfVersionResponse, ReportResponse, SellerPayoutResponse } from '@sudosos/api';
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
  SellerSettlementDetailContent,
  type SellerSettlementDetailContentProps,
} from '../components/SellerSettlementDetailContent';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({
  en: { 'seller-settlements': en },
  nl: { 'seller-settlements': nl },
});

const TRAIL = [{ label: 'Seller settlements', to: '/seller-settlements' }];

const SETTLED_PAYOUT: SellerPayoutResponse = {
  id: 12,
  createdAt: '2026-06-01T08:00:00.000Z',
  updatedAt: '2026-06-01T08:00:00.000Z',
  requestedBy: { id: 10, firstName: 'BAC', lastName: '' },
  amount: { amount: 14550, currency: 'EUR', precision: 2 },
  startDate: '2026-04-30T22:00:00.000Z',
  endDate: '2026-05-31T22:00:00.000Z',
  reference: 'Payout May 2026',
  reversedAt: null,
};

const SAMPLE_REPORT: ReportResponse = {
  forId: 10,
  fromDate: '2026-04-30T22:00:00.000Z',
  tillDate: '2026-05-31T22:00:00.000Z',
  totalExclVat: { amount: 12500, currency: 'EUR', precision: 2 },
  totalInclVat: { amount: 14550, currency: 'EUR', precision: 2 },
  transactionCount: 42,
  data: {
    products: [
      {
        count: 50,
        product: { id: 1, revision: 1, name: 'Hertog Jan 0.33L' } as never,
        totalExclVat: { amount: 8264, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
      {
        count: 25,
        product: { id: 2, revision: 1, name: 'Tosti' } as never,
        totalExclVat: { amount: 4236, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 4550, currency: 'EUR', precision: 2 },
      },
    ],
    vat: [
      {
        vat: { id: 1, name: 'High VAT', percentage: 21, hidden: false, deleted: false },
        totalExclVat: { amount: 8264, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
      {
        vat: { id: 2, name: 'Low VAT', percentage: 9, hidden: false, deleted: false },
        totalExclVat: { amount: 4236, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 4550, currency: 'EUR', precision: 2 },
      },
    ],
    categories: [
      {
        category: { id: 1, name: 'Beer', parentCategoryId: null } as never,
        totalExclVat: { amount: 8264, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
    ],
    pos: [
      {
        pos: { id: 1, revision: 1, name: 'Borrel Bar' } as never,
        totalExclVat: { amount: 12500, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 14550, currency: 'EUR', precision: 2 },
      },
    ],
    containers: [
      {
        container: { id: 1, revision: 1, name: 'Main Fridge' } as never,
        totalExclVat: { amount: 12500, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 14550, currency: 'EUR', precision: 2 },
      },
    ],
  },
};

const PDF_VERSIONS: PdfVersionResponse[] = [
  { id: 3, createdAt: '2026-06-01T08:05:00.000Z' },
  { id: 2, createdAt: '2026-06-01T08:00:00.000Z' },
];

const NOOP_PDF = {
  pending: false,
  pendingVersionId: null,
  error: null,
  downloadCurrent: async () => {},
  downloadVersion: async () => {},
};

function RoutedDetail(props: SellerSettlementDetailContentProps) {
  const rootRoute = createRootRoute({ component: Outlet });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () => <div />,
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements/$settlementId',
    component: () => <SellerSettlementDetailContent {...props} />,
  });
  const userRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/users/$userId',
    component: () => <div />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([dirRoute, detailRoute, userRoute]),
    history: createMemoryHistory({ initialEntries: ['/seller-settlements/12'] }),
  });

  return (
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
}

const baseArgs: SellerSettlementDetailContentProps = {
  state: 'ready',
  trail: TRAIL,
  payout: SETTLED_PAYOUT,
  reportState: 'loaded',
  report: SAMPLE_REPORT,
  pdfVersions: PDF_VERSIONS,
  canUpdate: true,
  canDelete: true,
  canReadUser: true,
  balanceState: 'loaded',
  organBalanceCents: 0,
  busyAction: null,
  actionError: null,
  pdf: NOOP_PDF,
  onAction: async () => true,
};

const meta: Meta<typeof RoutedDetail> = {
  title: 'Backoffice/SellerSettlements/Detail',
  component: RoutedDetail,
  args: baseArgs,
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Settled: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'SDS-SP-0012' })).toBeVisible();
    await expect(await canvas.findByText('Hertog Jan 0.33L')).toBeVisible();
  },
};

export const Drifted: Story = {
  args: {
    payout: { ...SETTLED_PAYOUT, amount: { amount: 10000, currency: 'EUR', precision: 2 } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Sales drift detected')).toBeVisible();
  },
};

export const Reversed: Story = {
  args: {
    payout: { ...SETTLED_PAYOUT, reversedAt: '2026-06-03T12:00:00.000Z' },
    reportState: 'unavailable',
    report: undefined,
  },
};

export const Loading: Story = {
  args: { state: 'loading', payout: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('seller-settlement-detail-loading')).toBeVisible();
  },
};

export const NotFound: Story = {
  args: { state: 'notFound', payout: undefined },
};

export const Failed: Story = {
  args: { state: 'failed', payout: undefined, onRetry: () => {} },
};

export const NoAccess: Story = {
  args: { state: 'noAccess', payout: undefined },
};
