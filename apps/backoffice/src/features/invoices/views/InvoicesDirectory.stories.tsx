import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type BalanceResponse,
  type BaseInvoiceResponse,
  type InvoiceDriftResponse,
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
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import { DriftBanner } from '../components/directory/DriftBanner';
import {
  InvoicesDirectoryContent,
  type InvoicesDirectoryContentProps,
} from '../components/directory/InvoicesDirectoryContent';
import { RecipientFilter } from '../components/directory/RecipientFilter';
import { ToInvoiceTab, type ToInvoiceTabProps } from '../components/directory/ToInvoiceTab';
import { parseInvoicesSearch } from '../hooks/search.pure';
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

function invoice(
  id: number,
  state: InvoiceState,
  overrides: Partial<BaseInvoiceResponse> = {},
): BaseInvoiceResponse {
  const person = { id: 40, firstName: 'Ada', lastName: 'Lovelace' };
  return {
    id,
    reference: `BAC-2026-${id}`,
    to: person,
    addressee: 'Ada Lovelace',
    attention: '',
    description: 'Borrel for the introduction week',
    currentState: { state, createdAt: '2026-03-01T12:00:00.000Z', changedBy: person },
    history: [],
    street: '',
    postalCode: '',
    city: '',
    country: '',
    date: '2026-03-01T11:00:00.000Z',
    totalInclVat: { amount: id * 1234, currency: 'EUR', precision: 2 },
    ...overrides,
  };
}

const INVOICES = [
  invoice(1, 'CREATED'),
  invoice(2, 'SENT'),
  invoice(3, 'PAID'),
  invoice(4, 'DELETED'),
];

const LONG = 'A very long name that keeps going well past what fits in one column of the table';

const LONG_INVOICE = invoice(5, 'SENT', {
  reference: `REF-${LONG}`,
  to: { id: 41, firstName: 'Wilhelmina-Alexandra', lastName: LONG },
  description: LONG,
  totalInclVat: { amount: 123456789, currency: 'EUR', precision: 2 },
});

const DRIFT = [{ invoice: INVOICES[1] }, { invoice: LONG_INVOICE }] as InvoiceDriftResponse[];

const TODO_ACCOUNTS: BalanceResponse[] = [
  {
    id: 50,
    firstName: 'Acme',
    lastName: 'Events',
    type: 'INVOICE',
    active: true,
    deleted: false,
    date: '2026-04-15T12:00:00.000Z',
    amount: { amount: -4250, currency: 'EUR', precision: 2 },
    nrFines: 0,
    lastTransactionDate: '2026-04-10T18:00:00.000Z',
  },
  {
    id: 51,
    firstName: 'Globex',
    lastName: 'Corp',
    type: 'INVOICE',
    active: true,
    deleted: false,
    date: '2026-04-15T12:00:00.000Z',
    amount: { amount: -1890, currency: 'EUR', precision: 2 },
    nrFines: 0,
    lastTransactionDate: null,
  },
];

const TRAIL = [{ label: 'Invoices', to: '/invoices' }];

const onRetry = fn();
const onTodoRetry = fn();
const onCreateFromTodo = fn();
const onSearchChange = fn();
const onClearFilters = fn();
const onSelectInvoice = fn();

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
    const user = createRoute({
      getParentRoute: () => root,
      path: '/users/$userId',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([list, detail, user]),
      history: createMemoryHistory({ initialEntries: ['/invoices'] }),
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

function StabilitySwapHarness(props: InvoicesDirectoryContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded(true)}
        type="button"
      >
        Toggle loaded state
      </button>
      <InvoicesDirectoryContent
        {...props}
        invoices={loaded ? INVOICES : []}
        state={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? INVOICES.length : 0}
      />
    </div>
  );
}

function ToInvoiceStabilitySwapHarness(
  props: InvoicesDirectoryContentProps & { todoProps: Omit<ToInvoiceTabProps, 'state' | 'accounts'> },
) {
  const [loaded, setLoaded] = useState(false);
  const { todoProps, ...directoryProps } = props;
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button
        className="sr-only"
        data-testid="toggle-todo-loaded"
        onClick={() => setLoaded(true)}
        type="button"
      >
        Toggle to-invoice loaded state
      </button>
      <InvoicesDirectoryContent
        {...directoryProps}
        canSeeTodo
        search={parseInvoicesSearch({ tab: 'todo' })}
        todoContent={
          <ToInvoiceTab
            {...todoProps}
            accounts={loaded ? TODO_ACCOUNTS : []}
            state={loaded ? 'loaded' : 'loading'}
          />
        }
        todoCount={loaded ? TODO_ACCOUNTS.length : 0}
      />
    </div>
  );
}

const meta: Meta<typeof InvoicesDirectoryContent> = {
  title: 'Backoffice/Invoices/InvoicesDirectory',
  component: InvoicesDirectoryContent,
  decorators: [
    (Story, context) => (
      <RoutedStory>
        {context.parameters.shellFrame ? (
          <BackofficeShellFrame
            access={SHELL_ACCESS}
            currentPathname="/invoices"
            maintenanceActive={false}
            navItems={[]}
            onRetryHydration={() => {}}
            onSignOut={() => {}}
            user={SHELL_USER}
            view="ready"
          >
            <Story />
          </BackofficeShellFrame>
        ) : (
          <div className="mx-auto flex max-w-[90rem] flex-col p-6 lg:h-dvh lg:min-h-[45rem]">
            <Story />
          </div>
        )}
      </RoutedStory>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    invoices: INVOICES,
    totalCount: 42,
    search: parseInvoicesSearch({}),
    canCreate: true,
    canList: true,
    trail: TRAIL,
    recipientFilter: <RecipientFilter onChange={fn()} toId={undefined} />,
    onSearchChange,
    onClearFilters,
    onRetry,
    onNewInvoice: fn(),
    onSelectInvoice,
  },
  beforeEach: async () => {
    onRetry.mockClear();
    onTodoRetry.mockClear();
    onCreateFromTodo.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof InvoicesDirectoryContent>;

export const Loading: Story = {
  args: { state: 'loading', invoices: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('invoices-directory-card')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(await canvas.findByTestId('invoices-directory-card-loading')).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Total' })).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { invoices: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No invoices yet.')).toBeInTheDocument();
  },
};

export const NoMatches: Story = {
  args: { invoices: [], totalCount: 0, search: parseInvoicesSearch({ q: 'nothing' }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('No invoices match the current filters.'),
    ).toBeInTheDocument();
    await expect(
      within(canvas.getByTestId('invoices-filters-card')).getByRole('button', {
        name: 'Clear filters',
      }),
    ).toBeEnabled();
  },
};

export const Failed: Story = {
  args: { state: 'error', invoices: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load invoices.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'BAC-2026-1' })).toBeInTheDocument();
    await expect(canvas.getByRole('combobox', { name: 'Recipient' })).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'New invoice' })).toBeInTheDocument();
    await expect(canvas.getByTestId('invoice-overdue-badge')).toHaveTextContent('Overdue');
  },
};

export const WithDrift: Story = {
  args: { driftBanner: <DriftBanner drift={DRIFT} trail={TRAIL} /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Show invoices' }));
    const banner = within(canvas.getByTestId('invoices-drift'));
    await waitFor(() => expect(banner.getByRole('link', { name: 'BAC-2026-2' })).toBeVisible());
    await expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);
  },
};

export const LongText: Story = {
  args: { invoices: [LONG_INVOICE], totalCount: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = await canvas.findByRole('link', { name: `REF-${LONG}` });
    await expect(link.scrollWidth).toBeGreaterThan(link.clientWidth);
    await expect(canvas.getByText('€ 1.234.567,89')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);
    const scroller = canvas.getByTestId('invoices-directory-card').querySelector('.overflow-auto')!;
    await expect(scroller.scrollWidth).toBe(scroller.clientWidth);
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('invoices-directory-card-loading')).toBeVisible();
    const boxes = () =>
      [
        canvas.getByRole('heading', { name: 'Invoices', level: 1 }),
        canvas.getByTestId('invoices-filters-card'),
        canvas.getByTestId('invoices-directory-card'),
      ].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'BAC-2026-1' })).toBeVisible();

    await expect(boxes()).toEqual(before);
  },
};

function filterRow(width: 1280 | 1366, language: 'en' | 'nl'): Story {
  return {
    globals: { viewport: { value: width === 1280 ? 'desktop' : 'laptop' } },
    parameters: {
      shellFrame: true,
      viewport: {
        options: {
          laptop: { name: 'Laptop 1366 x 768', styles: { width: '1366px', height: '768px' } },
        },
      },
    },
    args: { search: parseInvoicesSearch({ state: 'PAID' }) },
    beforeEach: async () => {
      await i18n.changeLanguage(language);
    },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const row = await canvas.findByTestId('invoices-filter-row');
      await expect(window.innerWidth).toBe(width);
      const bottoms = [...row.querySelectorAll('input, button')].map((control) => {
        const box = control.getBoundingClientRect();
        return Math.round(box.top + box.height / 2);
      });
      await expect(bottoms).toHaveLength(8);
      await expect(new Set(bottoms).size).toBe(1);
      await expect(row.scrollWidth).toBe(row.clientWidth);
    },
  };
}

export const FilterRowAt1280 = filterRow(1280, 'en');
export const FilterRowAt1280Dutch = filterRow(1280, 'nl');
export const FilterRowAt1366 = filterRow(1366, 'en');
export const FilterRowAt1366Dutch = filterRow(1366, 'nl');

const todoTabProps = {
  canLookUpUsers: true,
  trail: TRAIL,
  onRetry: onTodoRetry,
  onCreateInvoice: onCreateFromTodo,
};

export const ToInvoiceLoading: Story = {
  args: {
    canSeeTodo: true,
    search: parseInvoicesSearch({ tab: 'todo' }),
    todoCount: 0,
    todoContent: <ToInvoiceTab {...todoTabProps} accounts={[]} state="loading" />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('to-invoice-card')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(await canvas.findByTestId('to-invoice-card-loading')).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Balance' })).toBeInTheDocument();
  },
};

export const ToInvoiceEmpty: Story = {
  args: {
    canSeeTodo: true,
    search: parseInvoicesSearch({ tab: 'todo' }),
    todoCount: 0,
    todoContent: <ToInvoiceTab {...todoTabProps} accounts={[]} state="loaded" />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('All invoice accounts are settled.')).toBeInTheDocument();
  },
};

export const ToInvoiceFailed: Story = {
  args: {
    canSeeTodo: true,
    search: parseInvoicesSearch({ tab: 'todo' }),
    todoCount: 0,
    todoContent: <ToInvoiceTab {...todoTabProps} accounts={[]} state="error" />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not load accounts to invoice.',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onTodoRetry).toHaveBeenCalledTimes(1);
  },
};

export const ToInvoiceLoaded: Story = {
  args: {
    canSeeTodo: true,
    search: parseInvoicesSearch({ tab: 'todo' }),
    todoCount: TODO_ACCOUNTS.length,
    todoContent: <ToInvoiceTab {...todoTabProps} accounts={TODO_ACCOUNTS} state="loaded" />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Acme Events' })).toBeInTheDocument();
    const createButtons = canvas.getAllByRole('button', { name: 'Create invoice' });
    await userEvent.click(createButtons[0]!);
    await expect(onCreateFromTodo).toHaveBeenCalledWith(50);
  },
};

export const ToInvoiceLoadingToLoadedStability: Story = {
  render: (args) => <ToInvoiceStabilitySwapHarness {...args} todoProps={todoTabProps} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('to-invoice-card-loading')).toBeVisible();
    const boxes = () =>
      [
        canvas.getByRole('heading', { name: 'Invoices', level: 1 }),
        canvas.getByTestId('invoices-directory-tabs'),
        canvas.getByTestId('to-invoice-card'),
      ].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();

    await userEvent.click(canvas.getByTestId('toggle-todo-loaded'));
    await expect(await canvas.findByRole('link', { name: 'Acme Events' })).toBeVisible();

    await expect(boxes()).toEqual(before);
  },
};
