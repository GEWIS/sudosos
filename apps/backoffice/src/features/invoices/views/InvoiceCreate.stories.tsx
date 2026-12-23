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
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import type { DatePreset } from '../hooks/heatmap.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import {
  InvoiceCreateFrame,
  type InvoiceCreateFrameProps,
  type InvoicePeriod,
} from './InvoiceCreateView';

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

function makePurchase(
  id: number,
  day: string,
  productName: string,
  amount: number,
  unitCents: number,
  vat: number,
): TransactionResponse {
  return {
    id,
    createdAt: `${day}T20:00:00.000Z`,
    pointOfSale: { id: 1, name: 'BAC Borrel' },
    totalPriceInclVat: money(unitCents * amount),
    subTransactions: [
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [
          {
            amount,
            product: {
              name: productName,
              priceInclVat: money(unitCents),
              vat: { percentage: vat },
            },
          },
        ],
      },
    ],
  } as unknown as TransactionResponse;
}

function makeMixedPurchase(
  id: number,
  day: string,
  items: Array<{ productName: string; amount: number; unitCents: number; vat: number }>,
): TransactionResponse {
  const totalCents = items.reduce((sum, item) => sum + item.unitCents * item.amount, 0);
  return {
    id,
    createdAt: `${day}T20:00:00.000Z`,
    pointOfSale: { id: 1, name: 'BAC Borrel' },
    totalPriceInclVat: money(totalCents),
    subTransactions: [
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: items.map(({ productName, amount, unitCents, vat }) => ({
          amount,
          product: {
            name: productName,
            priceInclVat: money(unitCents),
            vat: { percentage: vat },
          },
        })),
      },
    ],
  } as unknown as TransactionResponse;
}

const PURCHASES: TransactionResponse[] = [
  makePurchase(901, '2026-12-01', 'Grolsch Premium Pilsner', 24, 121, 21),
  makePurchase(902, '2026-12-04', 'Coca-Cola Zero', 12, 109, 9),
  makeMixedPurchase(903, '2026-12-08', [
    { productName: 'Beer fust 50L', amount: 1, unitCents: 12100, vat: 21 },
    { productName: 'Cheese Platter', amount: 5, unitCents: 500, vat: 9 },
  ]),
  makePurchase(904, '2026-12-10', 'Grolsch Premium Pilsner', 18, 121, 21),
];

const MANY: TransactionResponse[] = Array.from({ length: 300 }, (_, index) => {
  const vat = index % 2 === 0 ? 21 : 9;
  const day = String((index % 27) + 1).padStart(2, '0');
  const productIndex = (index % 12) + 1;
  const name = `Item ${String(productIndex).padStart(2, '0')} Special Beverage`;
  return makePurchase(1000 + index, `2026-12-${day}`, name, 24, vat === 21 ? 121 : 109, vat);
});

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
    active: true,
    deleted: false,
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
    active: true,
    deleted: false,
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

function StoryFrame(props: InvoiceCreateFrameProps) {
  const [activePreset, setActivePreset] = useState<DatePreset | null>(props.activePreset ?? null);
  const [period, setPeriod] = useState<InvoicePeriod>(props.period);
  return (
    <InvoiceCreateFrame
      {...props}
      activePreset={activePreset}
      onApplyPreset={(preset) => {
        setActivePreset(preset);
        props.onApplyPreset?.(preset);
      }}
      onPeriodChange={(next) => {
        setPeriod(next);
        setActivePreset(null);
        props.onPeriodChange(next);
      }}
      onSelectCustomDates={() => {
        setActivePreset(null);
        props.onSelectCustomDates?.();
      }}
      period={period}
    />
  );
}

const meta: Meta<typeof InvoiceCreateFrame> = {
  title: 'Backoffice/Invoices/InvoiceCreate',
  component: InvoiceCreateFrame,
  render: (args) => <StoryFrame {...args} />,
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
    onSelectCustomDates: fn(),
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

const fillRequired: NonNullable<Story['play']> = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.type(await canvas.findByRole('textbox', { name: 'Reference' }), 'BAC-2026-009');
  await userEvent.type(canvas.getByRole('textbox', { name: 'Description' }), 'Gala drinks');
  await expect(canvas.getByRole('button', { name: 'Create invoice' })).toBeEnabled();
};

export const NoRecipient: Story = {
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
    await expect(canvas.getByRole('button', { name: 'Create invoice' })).toBeDisabled();
    await expect(canvas.getByText('Latest: BAC-2026-008')).toBeVisible();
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
    await expect(await canvas.findByTestId('eligible-summary')).toBeVisible();
    await expect(canvas.getByTestId('matched-span')).toHaveTextContent('Dec 1, 2026 - Dec 10, 2026');
    await expect(canvas.getByTestId('items-summary')).toHaveTextContent(
      '4 items \u00B7 4 purchases',
    );
    await expect(canvas.getByTestId('date-presets')).toBeVisible();
    await expect(canvas.queryByTestId('aggregated-lines-preview')).toBeNull();
    await expect(canvas.queryByTestId('dates-panel')).toBeNull();
    await expect(canvas.getByText('Latest: BAC-2026-008')).toBeVisible();
    await fillRequired(context);
    await noPageScroll();
  },
};

export const ItemsExpanded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Items (4)' }));
    const preview = await canvas.findByTestId('aggregated-lines-preview');
    await waitFor(() => expect(preview).toBeVisible());
    await expect(within(preview).getByText('Grolsch Premium Pilsner')).toBeVisible();
    await expect(within(preview).getByText('Beer fust 50L')).toBeVisible();
    await expect(canvas.queryByTestId('dates-panel')).toBeNull();
    await noPageScroll();
  },
};

export const ItemRowExpanded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Items (4)' }));
    const preview = within(await canvas.findByTestId('aggregated-lines-preview'));
    await userEvent.click(preview.getByRole('button', { name: /Beer fust 50L/ }));
    const details = await canvas.findByTestId('item-transactions-row');
    await waitFor(() => expect(details).toBeVisible());
    await expect(details).toHaveTextContent('BAC Borrel \u00B7 BAC');
    await expect(details).toHaveTextContent('also includes 5x Cheese Platter');
    await noPageScroll();
  },
};

export const DatesExpanded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const allButton = await canvas.findByRole('button', { name: 'All uninvoiced' });
    const customButton = canvas.getByRole('button', { name: 'Custom dates' });
    await expect(allButton).toHaveAttribute('aria-pressed', 'true');
    await expect(customButton).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(customButton);
    await waitFor(() => expect(canvas.getByTestId('purchase-heatmap')).toBeVisible());
    await expect(allButton).toHaveAttribute('aria-pressed', 'false');
    await expect(customButton).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.getByTestId('items-summary')).toHaveTextContent(
      '0 items \u00B7 0 of 4 purchases included',
    );
    await expect(canvas.getByLabelText('From')).toHaveValue('2026-12-01');
    await expect(canvas.getByLabelText('Till')).toHaveValue('2026-12-10');
    await expect(canvas.queryByTestId('aggregated-lines-preview')).toBeNull();
    await expect(within(canvas.getByTestId('dates-panel')).queryByRole('table')).toBeNull();

    const firstDay = canvasElement.querySelector<HTMLButtonElement>(
      '[data-testid="purchase-heatmap"] [data-bucket-key="2026-12-01"]',
    )!;
    await expect(firstDay).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(firstDay);
    await expect(firstDay).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.getByTestId('items-summary')).toHaveTextContent(
      '1 item \u00B7 1 of 4 purchases (3 excluded)',
    );

    await userEvent.click(canvas.getByRole('button', { name: 'Items (1)' }));
    await expect(customButton).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(canvas.getByTestId('aggregated-lines-preview')).toBeVisible());
    await expect(canvas.getByTestId('items-summary')).toHaveTextContent(
      '1 item \u00B7 1 of 4 purchases (3 excluded)',
    );

    await userEvent.click(customButton);
    await waitFor(() => expect(canvas.getByTestId('purchase-heatmap')).toBeVisible());
    await expect(
      canvasElement.querySelector(
        '[data-testid="purchase-heatmap"] [data-bucket-key="2026-12-01"]',
      ),
    ).toHaveAttribute('aria-pressed', 'true');
    await noPageScroll();
  },
};

export const ManyPurchases: Story = {
  args: { eligible: loaded(MANY) },
  play: async (context) => {
    const canvas = within(context.canvasElement);
    await fillRequired(context);
    const card = canvas.getByTestId('eligible-card');
    await expect(card.getBoundingClientRect().height).toBeLessThan(window.innerHeight);
    await userEvent.click(canvas.getByRole('button', { name: 'Items (12)' }));
    const filter = await canvas.findByTestId('aggregated-lines-filter');
    await waitFor(() => expect(filter).toBeVisible());
    await userEvent.type(filter, 'Item 05');
    await expect(
      within(canvas.getByTestId('aggregated-lines-preview')).getByText('Item 05 Special Beverage'),
    ).toBeVisible();
    await noPageScroll();
  },
};

export const PreviewFailed: Story = {
  args: {
    onPreview: fn(async () => {
      throw new ApiError(502, 'PDF failed', { code: 'PDF_SERVICE_FAILED' });
    }),
  },
  play: async (context) => {
    await fillRequired(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Preview PDF' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('The PDF service could not make this invoice.');
  },
};

export const Phone: Story = {
  globals: { viewport: { value: 'phone' } },
  play: async (context) => {
    const canvas = within(context.canvasElement);
    await fillRequired(context);
    await userEvent.click(canvas.getByRole('button', { name: 'Items (4)' }));
    const preview = within(await canvas.findByTestId('aggregated-lines-preview'));
    await userEvent.click(preview.getByRole('button', { name: /Beer fust 50L/ }));
    await waitFor(() => {
      const details = canvas.getByTestId('item-transactions-row');
      expect(details).toBeVisible();
      expect(details).toHaveTextContent('BAC Borrel \u00B7 BAC');
      expect(details).toHaveTextContent('also includes 5x Cheese Platter');
    });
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
    await expect(await canvas.findByTestId('eligible-summary')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Producten (4)' }));
    const preview = within(await canvas.findByTestId('aggregated-lines-preview'));
    await userEvent.click(preview.getByRole('button', { name: /Beer fust 50L/ }));
    await waitFor(() =>
      expect(canvas.getByTestId('item-transactions-row')).toHaveTextContent(
        'bevat ook 5x Cheese Platter',
      ),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Aangepaste datums' }));
    await waitFor(() => expect(canvas.getByTestId('purchase-heatmap')).toBeVisible());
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
