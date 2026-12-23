import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  ReportResponse,
  SalesDayResponse,
  SellerPayoutResponse,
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
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import {
  CreateSellerSettlementContent,
  type CreateSellerSettlementContentProps,
} from '../components/CreateSellerSettlementContent';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({
  en: { 'seller-settlements': en },
  nl: { 'seller-settlements': nl },
});

const SAMPLE_REPORT: ReportResponse = {
  forId: 11,
  fromDate: '2026-10-13T22:00:00.000Z',
  tillDate: '2026-10-14T22:00:00.000Z',
  totalExclVat: { amount: 5620, currency: 'EUR', precision: 2 },
  totalInclVat: { amount: 6800, currency: 'EUR', precision: 2 },
  transactionCount: 24,
  data: {
    products: [
      {
        count: 34,
        product: { id: 1, revision: 1, name: 'Borrel Beer' } as never,
        totalExclVat: { amount: 5620, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 6800, currency: 'EUR', precision: 2 },
      },
    ],
    vat: [
      {
        vat: { id: 1, name: 'High VAT', percentage: 21, hidden: false, deleted: false },
        totalExclVat: { amount: 5620, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 6800, currency: 'EUR', precision: 2 },
      },
    ],
    categories: [],
    pos: [],
    containers: [],
  },
};

const SALES_DAYS: SalesDayResponse[] = [
  {
    date: '2026-10-07',
    paid: { transactionCount: 12, totalInclVat: { amount: 3100, currency: 'EUR', precision: 2 } },
    unpaid: { transactionCount: 0, totalInclVat: { amount: 0, currency: 'EUR', precision: 2 } },
  },
  {
    date: '2026-10-14',
    paid: { transactionCount: 0, totalInclVat: { amount: 0, currency: 'EUR', precision: 2 } },
    unpaid: { transactionCount: 24, totalInclVat: { amount: 6800, currency: 'EUR', precision: 2 } },
  },
  {
    date: '2026-10-21',
    paid: { transactionCount: 2, totalInclVat: { amount: 500, currency: 'EUR', precision: 2 } },
    unpaid: { transactionCount: 9, totalInclVat: { amount: 2150, currency: 'EUR', precision: 2 } },
  },
];

const LAST_PAYOUT: SellerPayoutResponse = {
  id: 8,
  createdAt: '2026-09-30T10:00:00.000Z',
  updatedAt: '2026-09-30T10:00:00.000Z',
  requestedBy: { id: 11, firstName: 'I.V.V.', lastName: '' },
  amount: { amount: 4200, currency: 'EUR', precision: 2 },
  startDate: '2026-09-01T00:00:00.000Z',
  endDate: '2026-09-29T22:00:00.000Z',
  reference: 'Sales I.V.V Borrel September',
  reversedAt: null,
};

function RoutedCreate(props: CreateSellerSettlementContentProps) {
  const rootRoute = createRootRoute({ component: Outlet });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () => <div />,
  });
  const createRouteDef = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements/new',
    component: () => <CreateSellerSettlementContent {...props} />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([dirRoute, createRouteDef]),
    history: createMemoryHistory({ initialEntries: ['/seller-settlements/new'] }),
  });

  return (
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
}

const baseArgs: CreateSellerSettlementContentProps = {
  organId: 11,
  organInactive: false,
  organBalanceCents: 8950,
  showBalance: true,
  lastActivePayout: LAST_PAYOUT,
  organPicker: <div className="text-sm font-medium">I.V.V.</div>,
  preset: 'custom',
  selectedMonth: '2026-10',
  fromDay: '2026-10-14',
  tillDay: '2026-10-14',
  clampedToNow: false,
  salesDays: SALES_DAYS,
  salesDaysLoading: false,
  overlaps: [],
  previewReport: SAMPLE_REPORT,
  previewLoading: false,
  reference: 'Sales I.V.V Borrel October',
  fieldErrors: {},
  submitError: null,
  submitting: false,
  onPresetChange: () => {},
  onMonthChange: () => {},
  onFromDayChange: () => {},
  onTillDayChange: () => {},
  onSelectActivityDay: () => {},
  onReferenceChange: () => {},
  onSubmit: () => {},
};

const meta: Meta<typeof RoutedCreate> = {
  title: 'Backoffice/SellerSettlements/Create',
  component: RoutedCreate,
  args: baseArgs,
};

export default meta;
type Story = StoryObj<typeof meta>;

export const ActivityRangeWithDayStrip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Borrel Beer')).toBeVisible();
    await expect(await canvas.findByText('14 Oct')).toBeVisible();
  },
};

export const MonthlyPreset: Story = {
  args: {
    preset: 'lastMonth',
    selectedMonth: '2026-05',
    reference: 'Payout May 2026',
  },
};

export const OverlapWarning: Story = {
  args: {
    overlaps: [LAST_PAYOUT],
  },
};

export const ZeroSales: Story = {
  args: {
    previewReport: {
      ...SAMPLE_REPORT,
      totalExclVat: { amount: 0, currency: 'EUR', precision: 2 },
      totalInclVat: { amount: 0, currency: 'EUR', precision: 2 },
      transactionCount: 0,
    },
  },
};
