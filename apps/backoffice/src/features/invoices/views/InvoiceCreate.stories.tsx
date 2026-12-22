import {
  ApiError,
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type BalanceResponse,
  type InvoiceResponseTypes,
  type SessionUser,
  type TransactionResponse,
  type UserResponse,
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
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { InvoiceCreateFrame, type InvoiceCreateFrameProps } from './InvoiceCreateView';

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

const COMPANY = {
  id: 50,
  type: 'INVOICE',
  firstName: 'Acme',
  lastName: 'Events',
  active: true,
  deleted: false,
} as UserResponse;

function purchase(index: number): TransactionResponse {
  const vat = index % 2 === 0 ? 21 : 9;
  const day = String((index % 27) + 1).padStart(2, '0');
  return {
    id: 900 + index,
    createdAt: `2026-12-${day}T20:00:00.000Z`,
    pointOfSale: { id: 1, name: 'BAC Borrel' },
    totalPriceInclVat: money(121 * 24),
    subTransactions: [
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [
          {
            amount: 24,
            product: {
              name: 'Grolsch Premium Pilsner',
              priceInclVat: money(121),
              vat: { percentage: vat },
            },
          },
        ],
      },
    ],
  } as unknown as TransactionResponse;
}

const PURCHASES = Array.from({ length: 4 }, (_, index) => purchase(index));
const MANY = Array.from({ length: 300 }, (_, index) => purchase(index));

const LAST_RECIPIENT_INVOICE = {
  id: 8,
  reference: 'BAC-2026-008',
  date: '2026-11-30T11:00:00.000Z',
} as InvoiceResponseTypes;

const TODO_ACCOUNTS: BalanceResponse[] = [
  {
    id: 50,
    firstName: 'Acme',
    lastName: 'Events',
    type: 'INVOICE',
    date: '2026-12-15T12:00:00.000Z',
    amount: money(-5808),
    nrFines: 0,
    lastTransactionDate: '2026-12-10T20:00:00.000Z',
  },
  {
    id: 51,
    firstName: 'Globex',
    lastName: 'Corp',
    type: 'INVOICE',
    date: '2026-12-15T12:00:00.000Z',
    amount: money(-2420),
    nrFines: 0,
    lastTransactionDate: '2026-12-08T20:00:00.000Z',
  },
];

const loaded = (transactions: TransactionResponse[]): InvoiceCreateFrameProps['eligible'] => ({
  state: 'loaded',
  transactions,
  checking: false,
  refreshFailed: false,
});

function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const create = createRoute({
      getParentRoute: () => root,
      path: '/invoices/new',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([create]),
      history: createMemoryHistory({ initialEntries: ['/invoices/new'] }),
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

function SwapHarness({ to, ...args }: InvoiceCreateFrameProps & { to: InvoiceCreateFrameProps['eligible'] }) {
  const [eligible, setEligible] = useState<InvoiceCreateFrameProps['eligible']>({ state: 'loading' });
  return (
    <div>
      <button className="sr-only" data-testid="swap" onClick={() => setEligible(to)} type="button">
        Swap state
      </button>
      <InvoiceCreateFrame {...args} eligible={eligible} />
    </div>
  );
}

const meta: Meta<typeof InvoiceCreateFrame> = {
  title: 'Backoffice/Invoices/InvoiceCreate',
  component: InvoiceCreateFrame,
  decorators: [
    (Story) => (
      <RoutedStory>
        <BackofficeShellFrame
          access={SHELL_ACCESS}
          currentPathname="/invoices/new"
          maintenanceActive={false}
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
    recipient: COMPANY,
    onRecipientChange: fn(),
    period: { from: '2000-01-01', till: '' },
    onPeriodChange: fn(),
    activePreset: 'all',
    onApplyPreset: fn(),
    latestRecipientInvoice: LAST_RECIPIENT_INVOICE,
    latestReference: 'BAC-2026-008',
    todoAccounts: TODO_ACCOUNTS,
    onQuickPick: fn(),
    eligible: loaded(PURCHASES),
    onRefresh: fn(),
    defaults: {
      user: COMPANY,
      street: 'Den Dolech 2',
      postalCode: '5612 AZ',
      city: 'Eindhoven',
      country: 'Netherlands',
      automatic: false,
    },
    defaultsFailed: false,
    onRetryDefaults: fn(),
    canUpdateDefaults: true,
    onPreview: fn(async () => new Blob(['%PDF'], { type: 'application/pdf' })),
    onCreate: fn(async () => {}),
  },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof InvoiceCreateFrame>;

const noPageScroll = () => expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);

const selectAllAndFill: NonNullable<Story['play']> = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole('checkbox', { name: 'Select all purchases' }));
  await userEvent.type(canvas.getByRole('textbox', { name: 'Reference' }), 'BAC-2026-009');
  await userEvent.type(canvas.getByRole('textbox', { name: 'Description' }), 'Gala drinks');
  await expect(canvas.getByRole('button', { name: 'Create invoice' })).toBeEnabled();
};

export const NoRecipient: Story = {
  args: {
    recipient: null,
    eligible: { state: 'idle' },
    defaults: undefined,
    latestRecipientInvoice: null,
    todoAccounts: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Choose a recipient to see their unpaid purchases.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Create invoice' })).toBeDisabled();
    await expect(canvas.getByText('Latest: BAC-2026-008')).toBeVisible();
    await noPageScroll();
  },
};

export const NoRecipientWithQuickPick: Story = {
  args: {
    recipient: null,
    eligible: { state: 'idle' },
    defaults: undefined,
    latestRecipientInvoice: null,
    todoAccounts: TODO_ACCOUNTS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('quick-pick-panel')).toBeVisible();
    await expect(canvas.getByText('Acme Events')).toBeVisible();
    await noPageScroll();
  },
};

export const LoadingTransactions: Story = {
  args: { eligible: { state: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByTestId('eligible-skeleton')).toBeVisible();
  },
};

export const NoTransactions: Story = {
  args: { eligible: loaded([]) },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No unpaid purchases in this period.')).toBeVisible();
  },
};

export const FailedTransactions: Story = {
  args: { eligible: { state: 'failed', onRetry: fn() } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('Could not load the purchases.')).toBeVisible();
  },
};

export const Selected: Story = {
  play: async (context) => {
    const canvas = within(context.canvasElement);
    await expect(await canvas.findByTestId('purchase-heatmap')).toBeVisible();
    await expect(canvas.getByTestId('date-presets')).toBeVisible();
    await expect(canvas.getByText('Latest: BAC-2026-008')).toBeVisible();
    await selectAllAndFill(context);
    await noPageScroll();
  },
};

export const ManyPurchases: Story = {
  args: { eligible: loaded(MANY) },
  play: async (context) => {
    await selectAllAndFill(context);
    const card = within(context.canvasElement).getByTestId('eligible-card');
    await expect(card.getBoundingClientRect().height).toBeLessThan(window.innerHeight);
  },
};

export const PreviewFailed: Story = {
  args: {
    onPreview: fn(async () => {
      throw new ApiError(502, 'PDF failed', { code: 'PDF_SERVICE_FAILED' });
    }),
  },
  play: async (context) => {
    await selectAllAndFill(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Preview PDF' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('The PDF service could not make this invoice.');
  },
};

export const Phone: Story = {
  globals: { viewport: { value: 'phone' } },
  play: async (context) => {
    await selectAllAndFill(context);
    const [source] = within(context.canvasElement).getAllByText('BAC Borrel · BAC');
    await expect(source).toBeVisible();
    await noPageScroll();
  },
};

export const PhoneDutch: Story = {
  globals: { viewport: { value: 'phone' } },
  beforeEach: async () => {
    await i18n.changeLanguage('nl');
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'Alle aankopen selecteren' }));
    await noPageScroll();
  },
};

function stability(width: 'desktop' | 'phone', to: InvoiceCreateFrameProps['eligible']): Story {
  return {
    globals: { viewport: { value: width } },
    render: (args) => <SwapHarness {...args} to={to} />,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await expect(await canvas.findByTestId('eligible-skeleton')).toBeVisible();
      const box = (testId: string) => {
        const { left, top, width, height } = canvas.getByTestId(testId).getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      };
      const measure = () => [box('eligible-card'), box('billing-card')];
      const before = measure();
      await userEvent.click(canvas.getByTestId('swap'));
      await expect(measure()).toEqual(before);
    },
  };
}

export const LoadingToLoadedStability = stability('desktop', loaded(PURCHASES));
export const LoadingToLoadedStabilityPhone = stability('phone', loaded(PURCHASES));
export const LoadingToEmptyStability = stability('desktop', loaded([]));
export const LoadingToFailedStability = stability('phone', { state: 'failed', onRetry: () => {} });
