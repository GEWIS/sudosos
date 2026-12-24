import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type ReportResponse,
  type SalesDayResponse,
  type SellerPayoutResponse,
  type SessionUser,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { FormField, Input } from '@sudosos/ui';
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
  CreateSellerSettlementContent,
  type CreateSellerSettlementContentProps,
} from '../components/CreateSellerSettlementContent';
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
    date: '2026-09-30',
    paid: { transactionCount: 0, totalInclVat: { amount: 0, currency: 'EUR', precision: 2 } },
    unpaid: { transactionCount: 12, totalInclVat: { amount: 3100, currency: 'EUR', precision: 2 } },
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

interface RoutedCreateProps extends CreateSellerSettlementContentProps {
  shellFrame?: boolean;
}

function RoutedCreate({ shellFrame = false, ...props }: RoutedCreateProps) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const content = <CreateSellerSettlementContent {...props} />;
  const rootRoute = createRootRoute({ component: Outlet });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () => <div />,
  });
  const createRouteDef = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements/new',
    component: () =>
      shellFrame ? (
        <BackofficeShellFrame
          access={SHELL_ACCESS}
          currentPathname="/seller-settlements/new"
          maintenanceActive={false}
          navItems={[]}
          onRetryHydration={() => {}}
          onSignOut={() => {}}
          user={SHELL_USER}
          view="ready"
        >
          {content}
        </BackofficeShellFrame>
      ) : (
        content
      ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([dirRoute, createRouteDef]),
    history: createMemoryHistory({ initialEntries: ['/seller-settlements/new'] }),
  });

  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

const baseArgs: CreateSellerSettlementContentProps = {
  organId: 11,
  organInactive: false,
  organBalanceCents: 8950,
  showBalance: true,
  organPicker: (
    <FormField id="organ" label="Organ">
      <Input defaultValue="I.V.V." />
    </FormField>
  ),
  fromDay: '2026-10-14',
  tillDay: '2026-10-14',
  period: { startDate: '2026-10-13T22:00:00.000Z', endDate: '2026-10-14T22:00:00.000Z' },
  unsettledDays: SALES_DAYS,
  unsettledDaysLoading: false,
  unsettledDaysFailed: false,
  overlaps: [],
  previewReport: SAMPLE_REPORT,
  previewLoading: false,
  reference: 'Sales I.V.V Borrel October',
  fieldErrors: {},
  submitError: null,
  submitting: false,
  onSelectDay: () => {},
  onSelectMonth: () => {},
  onRetryDays: () => {},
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

export const SingleDay: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Borrel Beer')).toBeVisible();
    await expect(await canvas.findByRole('button', { name: /^14 Oct/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};

export const WholeMonth: Story = {
  args: {
    fromDay: '2026-10-01',
    tillDay: '2026-10-31',
    period: { startDate: '2026-09-30T22:00:00.000Z', endDate: '2026-10-31T23:00:00.000Z' },
    reference: 'Payout October 2026',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Whole month October 2026' }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
};

export const EverythingSettled: Story = {
  args: { fromDay: '', tillDay: '', period: undefined, unsettledDays: [], reference: '' },
};

export const DaysFailed: Story = {
  args: {
    fromDay: '',
    tillDay: '',
    period: undefined,
    unsettledDays: [],
    unsettledDaysFailed: true,
    reference: '',
  },
};

export const OverlapWarning: Story = {
  args: {
    overlaps: [LAST_PAYOUT],
  },
};

const MANY_DAYS: SalesDayResponse[] = ['2026-09', '2026-10'].flatMap((month) =>
  Array.from({ length: 24 }, (_, index) => ({
    ...SALES_DAYS[index % SALES_DAYS.length]!,
    date: `${month}-${String(index + 1).padStart(2, '0')}`,
  })),
);

const LONG_REPORT: ReportResponse = {
  ...SAMPLE_REPORT,
  data: {
    ...SAMPLE_REPORT.data,
    products: Array.from({ length: 40 }, (_, index) => ({
      ...SAMPLE_REPORT.data.products![0]!,
      product: { id: index + 1, revision: 1, name: `Product ${index + 1}` } as never,
    })),
  },
};

export const DesktopSideBySide: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: {
    shellFrame: true,
    fromDay: '2026-09-02',
    tillDay: '2026-09-05',
    period: { startDate: '2026-09-01T22:00:00.000Z', endDate: '2026-09-05T22:00:00.000Z' },
    unsettledDays: MANY_DAYS,
    previewReport: LONG_REPORT,
    overlaps: [LAST_PAYOUT],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const period = (await canvas.findByTestId('settlement-period-card')).getBoundingClientRect();
    const preview = canvas.getByTestId('settlement-preview-card').getBoundingClientRect();
    await expect(preview.top).toBeCloseTo(period.top, 0);
    await expect(preview.left).toBeGreaterThan(period.right);
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const submit = canvas.getByRole('button', { name: 'Create settlement' });
    await expect(submit.getBoundingClientRect().bottom).toBeLessThanOrEqual(doc.clientHeight);
    const days = canvas.getByTestId('unsettled-days-scroll');
    await expect(days.getBoundingClientRect().bottom).toBeLessThanOrEqual(doc.clientHeight);
    await expect(days.scrollHeight).toBeGreaterThan(days.clientHeight);
    await expect(days.scrollWidth).toBe(days.clientWidth);
  },
};

export const DesktopBeforeOrganPicked: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: {
    shellFrame: true,
    organId: undefined,
    fromDay: '',
    tillDay: '',
    period: undefined,
    unsettledDays: [],
    previewReport: undefined,
    reference: '',
  },
};

export const DesktopPreviewLoading: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  args: {
    shellFrame: true,
    unsettledDaysLoading: true,
    previewLoading: true,
    previewReport: undefined,
  },
};

export const PhoneStacked: Story = {
  globals: { viewport: { value: 'phone' } },
  parameters: { layout: 'fullscreen' },
  args: { shellFrame: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const period = (await canvas.findByTestId('settlement-period-card')).getBoundingClientRect();
    const preview = canvas.getByTestId('settlement-preview-card').getBoundingClientRect();
    await expect(preview.top).toBeGreaterThan(period.bottom);
    const doc = document.documentElement;
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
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
