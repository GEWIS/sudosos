import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type PdfVersionResponse,
  type ReportResponse,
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
import { expect, userEvent, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import {
  SellerSettlementDetailContent,
  type SellerSettlementDetailContentProps,
} from '../components/SellerSettlementDetailContent';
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

interface RoutedDetailProps extends SellerSettlementDetailContentProps {
  shellFrame?: boolean;
  maintenanceActive?: boolean;
}

function TabbedDetail({
  tab: initialTab = 'overview',
  ...props
}: SellerSettlementDetailContentProps) {
  const [tab, setTab] = useState(initialTab);
  return <SellerSettlementDetailContent {...props} onTabChange={setTab} tab={tab} />;
}

function RoutedDetail({
  shellFrame = false,
  maintenanceActive = false,
  ...props
}: RoutedDetailProps) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const detail = <TabbedDetail {...props} />;
  const rootRoute = createRootRoute({ component: Outlet });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () => <div />,
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements/$settlementId',
    component: () =>
      shellFrame ? (
        <BackofficeShellFrame
          access={SHELL_ACCESS}
          currentPathname="/seller-settlements/12"
          maintenanceActive={maintenanceActive}
          navItems={[]}
          onRetryHydration={() => {}}
          onSignOut={() => {}}
          user={SHELL_USER}
          view="ready"
        >
          {detail}
        </BackofficeShellFrame>
      ) : (
        detail
      ),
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
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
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
    await expect(canvas.getByText('Payout May 2026')).toBeVisible();
    await userEvent.click(canvas.getByRole('tab', { name: 'Sales breakdown' }));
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

const LONG_REPORT: ReportResponse = {
  ...SAMPLE_REPORT,
  data: {
    ...SAMPLE_REPORT.data,
    products: Array.from({ length: 50 }, (_, index) => ({
      ...SAMPLE_REPORT.data.products![0]!,
      product: {
        id: index + 1,
        revision: 1,
        name: `Product ${String(index + 1).padStart(2, '0')}`,
      } as never,
    })),
  },
};

const MANY_PDF_VERSIONS: PdfVersionResponse[] = Array.from({ length: 12 }, (_, index) => ({
  id: 12 - index,
  createdAt: '2026-06-01T08:00:00.000Z',
}));

async function expectNoPageScroll() {
  const doc = document.documentElement;
  await expect(doc.scrollHeight).toBe(doc.clientHeight);
  await expect(doc.scrollWidth).toBe(doc.clientWidth);
}

async function expectReportScrollsInsideShell(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await expect(await canvas.findByText('Product 01')).toBeInTheDocument();
  await expectNoPageScroll();
  const panel = canvas.getByRole('tabpanel', { name: 'Products' });
  await expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
  await expect(panel.clientHeight).toBeGreaterThan(150);
}

export const DesktopOverviewShellFit: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: { shellFrame: true, pdfVersions: MANY_PDF_VERSIONS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Version #12')).toBeVisible();
    await expectNoPageScroll();
    const panel = canvas.getByRole('tabpanel', { name: 'Overview' });
    await expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
  },
};

export const FullHdSalesShellFit: Story = {
  globals: { viewport: { value: 'fullHd' } },
  parameters: { layout: 'fullscreen' },
  args: { shellFrame: true, tab: 'sales', report: LONG_REPORT },
  play: ({ canvasElement }) => expectReportScrollsInsideShell(canvasElement),
};

export const DesktopDriftedSalesShellFitWithMaintenanceBanner: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: {
    ...Drifted.args,
    shellFrame: true,
    maintenanceActive: true,
    tab: 'sales',
    report: LONG_REPORT,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Sales drift detected')).toBeVisible();
    await expect(canvas.getByText('SudoSOS is in maintenance')).toBeVisible();
    await expectReportScrollsInsideShell(canvasElement);
  },
};
