import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type BaseTransactionResponse,
  type InvoiceResponse,
  type InvoiceState,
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
import type { InvoiceSources } from '../components/detail/InvoiceEntriesTab';
import type { InvoiceDetailTab } from '../hooks/search.pure';
import type { InvoicePdfControl } from '../hooks/useInvoicePdf';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { InvoiceDetailFrame, type InvoiceDetailFrameProps } from './InvoiceDetailView';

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
  en: { invoices: en, ...shellLocale },
  nl: { invoices: nl, ...shellLocale },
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

const money = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
const person = { id: 40, firstName: 'Ada', lastName: 'Lovelace' };
const treasurer = { id: 1, firstName: 'Tess', lastName: 'Treasurer' };

function invoiceIn(state: InvoiceState, overrides: Partial<InvoiceResponse> = {}): InvoiceResponse {
  return {
    id: 7,
    reference: 'BAC-2026-007',
    to: person,
    addressee: 'Ada Lovelace',
    attention: '',
    description: 'Borrel for the introduction week',
    currentState: { state, createdAt: '2026-03-02T12:00:00.000Z', changedBy: treasurer },
    history: [],
    street: 'Den Dolech 2',
    postalCode: '5612 AZ',
    city: 'Eindhoven',
    country: 'Netherlands',
    date: '2026-03-01T11:00:00.000Z',
    totalInclVat: money(5192),
    transfer: { id: 5, description: 'Invoice Transfer', amountInclVat: money(5192) },
    creditTransfer:
      state === 'DELETED'
        ? { id: 6, description: 'Deletion of Invoice', amountInclVat: money(5192) }
        : undefined,
    invoiceEntries: [
      {
        description: 'Grolsch',
        amount: 24,
        priceInclVat: money(121),
        vatPercentage: 21,
        custom: false,
        transactionId: 900,
      },
      {
        description: 'Bitterballen',
        amount: 4,
        priceInclVat: money(572),
        vatPercentage: 9,
        custom: false,
        transactionId: 901,
      },
    ],
    ...overrides,
  };
}

const TRANSACTIONS: BaseTransactionResponse[] = [900, 901].map((id) => ({
  id,
  version: 1,
  createdAt: '2026-02-20T20:00:00.000Z',
  from: person,
  pointOfSale: { id: 1, name: 'BAC Borrel', revision: 1, useAuthentication: true },
  value: money(id === 900 ? 2904 : 2288),
  paidByTerminal: false,
}));

const PDF: InvoicePdfControl = { download: fn(), pending: null, error: null };

const LONG = 'A very long name that keeps going well past what fits in one column of the page';

function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const list = createRoute({
      getParentRoute: () => root,
      path: '/invoices',
      component: () => children,
    });
    const detail = createRoute({
      getParentRoute: () => root,
      path: '/invoices/$invoiceId',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([list, detail]),
      history: createMemoryHistory({ initialEntries: ['/invoices/7'] }),
    });
  });
  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

type ReadyProps = Extract<InvoiceDetailFrameProps, { state: 'ready' }>;

function StatefulFrame(props: ReadyProps) {
  const [tab, setTab] = useState<InvoiceDetailTab>(props.tab ?? 'overview');
  return <InvoiceDetailFrame {...props} onTabChange={setTab} tab={tab} />;
}

function StabilitySwapHarness(props: ReadyProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded(true)}
        type="button"
      >
        Toggle loaded state
      </button>
      {loaded ? <StatefulFrame {...props} /> : <InvoiceDetailFrame state="loading" />}
    </div>
  );
}

const meta: Meta<typeof StatefulFrame> = {
  title: 'Backoffice/Invoices/InvoiceDetail',
  component: StatefulFrame,
  decorators: [
    (Story, context) => (
      <RoutedStory>
        <BackofficeShellFrame
          access={SHELL_ACCESS}
          currentPathname="/invoices/7"
          maintenanceActive={Boolean(context.parameters.maintenanceActive)}
          navItems={[]}
          onRetryHydration={() => {}}
          onSignOut={() => {}}
          user={SHELL_USER}
          view="ready"
        >
          <Story />
        </BackofficeShellFrame>
      </RoutedStory>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'ready',
    invoice: invoiceIn('CREATED'),
    canUpdate: true,
    canDelete: true,
    canLookUp: true,
    tab: 'overview',
    busy: null,
    actionError: null,
    pdf: PDF,
    sources: { state: 'loaded', transactions: TRANSACTIONS },
    onSave: fn(async () => true),
    onChangeState: fn(),
    onCancel: fn(async () => true),
  },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof StatefulFrame>;

const noPageScroll = () =>
  expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);

export const Created: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'BAC-2026-007', level: 1 }),
    ).toBeInTheDocument();
    await expect(canvas.getByRole('textbox', { name: 'Reference' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Mark sent' })).toBeEnabled();
    await noPageScroll();
  },
};

export const UnsavedEdits: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Description' }), '!');
    await expect(canvas.getByRole('button', { name: 'Mark sent' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await expect(canvas.getByText('Save or undo your changes first.')).toBeVisible();
  },
};

export const CancelConfirm: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Cancel' }));
    const dialog = await within(document.body).findByRole('dialog');
    await expect(dialog).toHaveTextContent('Ada Lovelace');
  },
};

export const Sent: Story = {
  args: { invoice: invoiceIn('SENT', { date: '2099-03-01T11:00:00.000Z' }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('textbox', { name: 'Reference' })).toBeDisabled();
    await expect(canvas.queryByRole('button', { name: 'Save changes' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await expect(canvas.queryByTestId('invoice-overdue')).toBeNull();
  },
};

export const Overdue: Story = {
  args: { invoice: invoiceIn('SENT', { date: '2026-01-01T11:00:00.000Z' }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('invoice-overdue')).toHaveTextContent(
      /^Overdue \(\d+ days?\)$/,
    );
    await noPageScroll();
  },
};

export const Paid: Story = {
  args: { invoice: invoiceIn('PAID') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('textbox', { name: 'Reference' })).toBeDisabled();
    await expect(canvas.queryByRole('button', { name: 'Cancel' })).toBeNull();
  },
};

export const Cancelled: Story = {
  args: { invoice: invoiceIn('DELETED'), sources: { state: 'hidden' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Reversal')).toBeVisible();
    await userEvent.click(canvas.getByRole('tab', { name: 'Entries' }));
    await expect(await canvas.findByText(/saved when the invoice was cancelled/)).toBeVisible();
    await expect(canvas.queryByText('Source transactions')).toBeNull();
  },
};

export const Entries: Story = {
  args: { tab: 'entries' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Source transactions')).toBeVisible();
    await expect(canvas.getByRole('cell', { name: /#900/ })).toBeVisible();
    await noPageScroll();
  },
};

const MANY_ENTRIES = Array.from({ length: 40 }, (_, index) => ({
  description: `Product ${index + 1}`,
  amount: 2,
  priceInclVat: money(121),
  vatPercentage: index % 2 === 0 ? 21 : 9,
  custom: false,
  transactionId: 900 + index,
}));

const MANY_SOURCES: InvoiceSources = {
  state: 'loaded',
  transactions: MANY_ENTRIES.map((entry) => ({ ...TRANSACTIONS[0]!, id: entry.transactionId })),
};

const LONG_ENTRIES: Partial<ReadyProps> = {
  tab: 'entries',
  invoice: invoiceIn('CREATED', { invoiceEntries: MANY_ENTRIES }),
  sources: MANY_SOURCES,
};

const expectPageFitsWindow = async () => {
  const doc = document.documentElement;
  await expect(doc.scrollHeight).toBe(doc.clientHeight);
  await noPageScroll();
};

const expectScrollsInside = async (element: HTMLElement) => {
  await expect(element.scrollHeight).toBeGreaterThan(element.clientHeight);
  await expect(element.scrollWidth).toBe(element.clientWidth);
  await expect(element.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    document.documentElement.clientHeight,
  );
};

const expectEntriesFitShell: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(await canvas.findByText('Product 40')).toBeInTheDocument();
  await expectPageFitsWindow();
  await expectScrollsInside(canvas.getByTestId('invoice-entries-rows'));
  await expectScrollsInside(canvas.getByTestId('invoice-sources-rows'));
  await expect(
    canvas.getByRole('row', { name: /^Total/ }).getBoundingClientRect().bottom,
  ).toBeLessThan(document.documentElement.clientHeight);
};

export const OverviewShellFit: Story = {
  args: { invoice: invoiceIn('SENT') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const panel = await canvas.findByTestId('invoice-overview-panel');
    await expectPageFitsWindow();
    await expect(panel.scrollHeight).toBe(panel.clientHeight);
  },
};

export const OverviewShellFitWithMaintenanceBanner: Story = {
  parameters: { maintenanceActive: true },
  args: { invoice: invoiceIn('SENT', { totalInclVat: money(6426) }), actionError: 'conflict' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const panel = await canvas.findByTestId('invoice-overview-panel');
    await expectPageFitsWindow();
    await expectScrollsInside(panel);
  },
};

export const EntriesShellFit: Story = {
  args: LONG_ENTRIES,
  play: expectEntriesFitShell,
};

export const EntriesShellFitWithMaintenanceBanner: Story = {
  parameters: { maintenanceActive: true },
  args: LONG_ENTRIES,
  play: expectEntriesFitShell,
};

export const CancelledEntriesShellFit: Story = {
  args: {
    tab: 'entries',
    invoice: invoiceIn('DELETED', { invoiceEntries: MANY_ENTRIES }),
    sources: { state: 'hidden' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Product 40')).toBeInTheDocument();
    await expectPageFitsWindow();
    await expectScrollsInside(canvas.getByTestId('invoice-entries-rows'));
  },
};

export const EntriesOnSmallLaptopScrollUnderTabs: Story = {
  globals: { viewport: { value: 'smallLaptop' } },
  parameters: {
    viewport: {
      options: {
        smallLaptop: {
          name: 'Small laptop 1024 x 768',
          styles: { width: '1024px', height: '768px' },
          type: 'desktop',
        },
      },
    },
  },
  args: LONG_ENTRIES,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Product 40')).toBeInTheDocument();
    await expect(document.documentElement.clientWidth).toBe(1024);
    await expectPageFitsWindow();
    await expectScrollsInside(canvas.getByTestId('invoice-entries-panel'));
    const rows = canvas.getByTestId('invoice-entries-rows');
    await expect(rows.scrollHeight).toBe(rows.clientHeight);
  },
};

export const EntriesOnPhoneScrollThePage: Story = {
  globals: { viewport: { value: 'phone' } },
  args: LONG_ENTRIES,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Product 40')).toBeInTheDocument();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBeLessThanOrEqual(doc.clientHeight);
    const main = canvas.getByRole('main');
    await expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
    await noPageScroll();
    const rows = canvas.getByTestId('invoice-entries-rows');
    await expect(rows.scrollHeight).toBe(rows.clientHeight);
  },
};

export const Loading: Story = {
  render: () => <InvoiceDetailFrame state="loading" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('invoice-detail-skeleton')).toHaveAttribute(
      'aria-busy',
      'true',
    );
  },
};

export const Failed: Story = {
  render: () => <InvoiceDetailFrame onRetry={fn()} state="failed" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not load this invoice.',
    );
  },
};

export const NotFound: Story = {
  render: () => <InvoiceDetailFrame state="notFound" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Invoice not found' }),
    ).toBeInTheDocument();
  },
};

export const Drifted: Story = {
  args: { invoice: invoiceIn('SENT', { totalInclVat: money(6426) }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('invoice-drift')).toHaveTextContent(/€\s12,34 more/);
  },
};

export const ReadOnlyRole: Story = {
  args: { canUpdate: false, canDelete: false, canLookUp: false, sources: { state: 'hidden' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('You can view this invoice, but not change it.'),
    ).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Mark sent' })).toBeNull();
    await expect(canvas.queryByRole('link', { name: 'Ada Lovelace' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
  },
};

export const ActionFailed: Story = {
  args: { actionError: 'conflict', pdf: { ...PDF, error: 'service' } },
};

const LONG_INVOICE = invoiceIn('CREATED', {
  reference: `REF-${LONG}`,
  to: { id: 41, firstName: 'Wilhelmina-Alexandra', lastName: LONG },
  description: LONG,
});

export const LongText: Story = {
  args: { invoice: LONG_INVOICE },
  play: noPageScroll,
};

export const Phone: Story = {
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Cancel' })).toBeVisible();
    await noPageScroll();
  },
};

export const PhoneEntriesDutch: Story = {
  args: { tab: 'entries', invoice: invoiceIn('DELETED'), sources: { state: 'hidden' } },
  globals: { viewport: { value: 'phone' } },
  beforeEach: async () => {
    await i18n.changeLanguage('nl');
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Btw-overzicht')).toBeVisible();
    await noPageScroll();
  },
};

function stability(width: 'desktop' | 'phone', language: 'en' | 'nl'): Story {
  return {
    globals: { viewport: { value: width } },
    beforeEach: async () => {
      await i18n.changeLanguage(language);
    },
    render: (args) => <StabilitySwapHarness {...args} />,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await expect(await canvas.findByTestId('invoice-detail-skeleton')).toBeVisible();
      const box = (element: Element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      };
      const measure = () => ({
        headingTop: box(canvas.getByRole('heading', { level: 1 }))[1],
        tabs: box(canvas.getByTestId('invoice-detail-tabs')).slice(0, 3),
        form: box(canvas.getByTestId('invoice-form-card')),
        summary: box(canvas.getByTestId('invoice-summary-card')).slice(0, 3),
      });
      const before = measure();

      await userEvent.click(canvas.getByTestId('toggle-loaded'));
      await expect(
        await canvas.findByRole('textbox', {
          name: (language === 'en' ? en : nl).detail.form.reference,
        }),
      ).toBeVisible();

      await expect(measure()).toEqual(before);
    },
  };
}

export const LoadingToLoadedStability = stability('desktop', 'en');
export const LoadingToLoadedStabilityDutch = stability('desktop', 'nl');
export const LoadingToLoadedStabilityPhone = stability('phone', 'en');
export const LoadingToLoadedStabilityPhoneDutch = stability('phone', 'nl');
