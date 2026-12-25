import {
  can,
  canOpenAccessControl,
  canOpenCatalog,
  canOpenDebtAndFines,
  canOpenFinancialReporting,
  canOpenInvoices,
  canOpenMemberPayouts,
  canOpenOperations,
  canOpenPaymentRequests,
  canOpenPointsOfSale,
  canOpenSellerSettlements,
  canOpenTransactionsTransfers,
  canOpenUsers,
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type PermissionEntry,
  type SessionOrgan,
  type SessionUser,
} from '@sudosos/api';
import { SUPER_ADMIN_PERMISSIONS } from '@sudosos/api/testing';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { Button, GewisCrest } from '@sudosos/ui';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import {
  Banknote,
  BookOpen,
  FileText,
  Landmark,
  Receipt,
  Scale,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Users,
  Wallet,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { BackofficeFooter } from '../../../layouts/BackofficeFooter';
import {
  BackofficeShellFrame,
  type BackofficeShellView,
} from '../../../layouts/BackofficeLayout';
import { groupVisibleNavItems, type BackofficeNavItem } from '../../../layouts/navigation.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { BackofficeHomeContent } from './BackofficeHomeView';
import { BackofficeLoginPanel } from './LoginView';

const sliceLabels = {
  slices: {
    users: 'Users',
    accessControl: 'Access Control',
    catalog: 'Catalog',
    pointsOfSale: 'Points of Sale',
    invoices: 'Invoices',
    paymentRequests: 'Payment Requests',
    debtAndFines: 'Debt & Fines',
    memberPayouts: 'Member Payouts',
    sellerSettlements: 'Seller Settlements',
    transactions: 'Transactions & Transfers',
    reporting: 'Financial Reporting',
    operations: 'System Operations',
  },
};

const i18n = createSudososI18n(authLocales, {
  en: { shell: en, ...sliceLabels },
  nl: { shell: nl, ...sliceLabels },
});

const adminUser: SessionUser = {
  id: 1,
  type: 'LOCAL_ADMIN',
  firstName: 'Ada',
  lastName: 'Treasurer',
  email: 'ada@sudosos.nl',
};

const sellerUser: SessionUser = {
  id: 2,
  type: 'MEMBER',
  firstName: 'Bram',
  lastName: 'Committee',
  email: 'bram@gewis.nl',
};

const memberUser: SessionUser = {
  id: 3,
  type: 'LOCAL_USER',
  firstName: 'Mila',
  lastName: 'Member',
  email: 'mila@sudosos.nl',
};

const storyToken = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ user: { id: 1 } }))}.sig`;

const SELLER_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'PointOfSale', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transaction', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
];

const NARROW_INVOICE_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'Invoice', attributes: ['*'] },
];

const ALL_DEMO_NAV_ITEMS: readonly BackofficeNavItem[] = [
  {
    id: 'users',
    domain: 'people',
    order: 1,
    to: '/users',
    labelKey: 'slices.users',
    icon: Users,
    isAllowed: ({ can: check }) => canOpenUsers(check),
  },
  {
    id: 'access-control',
    domain: 'people',
    order: 2,
    to: '/access-control',
    labelKey: 'slices.accessControl',
    icon: Shield,
    isAllowed: ({ can: check }) => canOpenAccessControl(check),
  },
  {
    id: 'catalog',
    domain: 'catalog',
    order: 1,
    to: '/catalog',
    labelKey: 'slices.catalog',
    icon: ShoppingBag,
    isAllowed: ({ can: check }) => canOpenCatalog(check),
  },
  {
    id: 'points-of-sale',
    domain: 'catalog',
    order: 2,
    to: '/points-of-sale',
    labelKey: 'slices.pointsOfSale',
    icon: Store,
    isAllowed: ({ can: check }) => canOpenPointsOfSale(check),
  },
  {
    id: 'invoices',
    domain: 'money-in',
    order: 1,
    to: '/invoices',
    labelKey: 'slices.invoices',
    icon: FileText,
    isAllowed: ({ can: check }) => canOpenInvoices(check),
  },
  {
    id: 'payment-requests',
    domain: 'money-in',
    order: 2,
    to: '/payment-requests',
    labelKey: 'slices.paymentRequests',
    icon: Receipt,
    isAllowed: ({ can: check }) => canOpenPaymentRequests(check),
  },
  {
    id: 'debt-and-fines',
    domain: 'money-in',
    order: 3,
    to: '/debt-and-fines',
    labelKey: 'slices.debtAndFines',
    icon: Scale,
    isAllowed: ({ can: check }) => canOpenDebtAndFines(check),
  },
  {
    id: 'member-payouts',
    domain: 'money-out',
    order: 1,
    to: '/member-payouts',
    labelKey: 'slices.memberPayouts',
    icon: Wallet,
    isAllowed: ({ can: check }) => canOpenMemberPayouts(check),
  },
  {
    id: 'seller-settlements',
    domain: 'money-out',
    order: 2,
    to: '/seller-settlements',
    labelKey: 'slices.sellerSettlements',
    icon: Banknote,
    isAllowed: ({ can: check }) => canOpenSellerSettlements(check),
  },
  {
    id: 'transactions-transfers',
    domain: 'ledger',
    order: 1,
    to: '/transactions-transfers',
    labelKey: 'slices.transactions',
    icon: BookOpen,
    isAllowed: ({ can: check }) => canOpenTransactionsTransfers(check),
  },
  {
    id: 'financial-reporting',
    domain: 'ledger',
    order: 2,
    to: '/financial-reporting',
    labelKey: 'slices.reporting',
    icon: Landmark,
    isAllowed: ({ can: check }) => canOpenFinancialReporting(check),
  },
  {
    id: 'operations',
    domain: 'operations',
    order: 1,
    to: '/operations',
    labelKey: 'slices.operations',
    icon: Settings,
    isAllowed: ({ can: check }) => canOpenOperations(check),
  },
];

const SELLER_ORGANS: readonly SessionOrgan[] = [
  { id: 10, firstName: 'BAC', active: true, deleted: false, type: 'ORGAN' },
  { id: 11, firstName: 'OldComm', active: false, deleted: true, type: 'ORGAN' },
];

function accessFor(user: SessionUser, permissions: readonly PermissionEntry[]): BackofficeAccessInput {
  return {
    user,
    token: storyToken,
    can: (action, relation, resource, attribute) =>
      can(permissions, action, relation, resource, attribute),
  };
}

function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    const splat = createRoute({ getParentRoute: () => root, path: '$', component: () => children });
    return createRouter({
      routeTree: root.addChildren([home, splat]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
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

interface ShellStoryProps {
  view: Exclude<BackofficeShellView, 'hidden'>;
  user?: SessionUser;
  permissions?: readonly PermissionEntry[];
  navItems?: readonly BackofficeNavItem[];
  organs?: readonly SessionOrgan[];
  maintenanceActive?: boolean;
  onRetryHydration?: () => void;
  onSignOut?: () => void;
}

const onRetryHydration = fn();
const onSignOut = fn();

function ShellStory({
  view,
  user = adminUser,
  permissions = SUPER_ADMIN_PERMISSIONS,
  navItems = [],
  organs = [],
  maintenanceActive = false,
  onRetryHydration: handleRetry = onRetryHydration,
  onSignOut: handleSignOut = onSignOut,
}: ShellStoryProps) {
  const access = accessFor(user, permissions);
  const groups = groupVisibleNavItems(navItems, access);

  return (
    <BackofficeShellFrame
      access={access}
      currentPathname="/"
      maintenanceActive={maintenanceActive}
      navItems={navItems}
      onRetryHydration={handleRetry}
      onSignOut={handleSignOut}
      user={user}
      view={view}
    >
      <BackofficeHomeContent groups={groups} organs={organs} />
    </BackofficeShellFrame>
  );
}

function StabilitySwapHarness() {
  const [loaded, setLoaded] = useState(false);
  const access = accessFor(adminUser, SUPER_ADMIN_PERMISSIONS);

  return (
    <div>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded((value) => !value)}
        type="button"
      >
        Toggle loaded state
      </button>
      <BackofficeShellFrame
        access={access}
        currentPathname="/"
        maintenanceActive={false}
        navItems={[]}
        onRetryHydration={onRetryHydration}
        onSignOut={onSignOut}
        user={adminUser}
        view={loaded ? 'ready' : 'hydrating'}
      >
        <BackofficeHomeContent groups={[]} organs={[]} />
      </BackofficeShellFrame>
    </div>
  );
}

async function assertLayoutStability(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await expect(await canvas.findByRole('status')).toHaveTextContent('Loading backoffice');

  const mainLoading = canvas.getByRole('main').getBoundingClientRect();
  const headingLoading = canvas
    .getByRole('heading', { name: 'Backoffice', level: 1 })
    .getBoundingClientRect();
  const cardLoading = canvas.getByTestId('backoffice-loading-card').getBoundingClientRect();

  await userEvent.click(canvas.getByTestId('toggle-loaded'));
  await expect(await canvas.findByTestId('backoffice-empty-card')).toBeVisible();

  const mainLoaded = canvas.getByRole('main').getBoundingClientRect();
  const headingLoaded = canvas
    .getByRole('heading', { name: 'Backoffice', level: 1 })
    .getBoundingClientRect();
  const cardLoaded = canvas.getByTestId('backoffice-empty-card').getBoundingClientRect();

  await expect(mainLoaded.left).toBe(mainLoading.left);
  await expect(mainLoaded.top).toBe(mainLoading.top);
  await expect(mainLoaded.width).toBe(mainLoading.width);
  await expect(headingLoaded.left).toBe(headingLoading.left);
  await expect(headingLoaded.top).toBe(headingLoading.top);
  await expect(headingLoaded.height).toBe(headingLoading.height);
  await expect(cardLoaded.left).toBe(cardLoading.left);
  await expect(cardLoaded.top).toBe(cardLoading.top);
  await expect(cardLoaded.width).toBe(cardLoading.width);
  await expect(cardLoaded.height).toBe(cardLoading.height);
}

const meta: Meta<typeof ShellStory> = {
  title: 'Backoffice/Shell',
  component: ShellStory,
  decorators: [
    (Story) => (
      <RoutedStory>
        <Story />
      </RoutedStory>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  beforeEach: async () => {
    onRetryHydration.mockClear();
    onSignOut.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof ShellStory>;

export const Loading: Story = {
  args: { view: 'hydrating' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Backoffice', level: 1 })).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading backoffice');
    await expect(canvas.getByTestId('backoffice-loading-skeleton')).toBeVisible();
  },
};

export const AccessUnknown: Story = {
  args: { view: 'access-unknown' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Access unknown', level: 1 }),
    ).toBeVisible();
    await expect(
      canvas.getByText('We could not check your permissions. Check your connection and try again.'),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetryHydration).toHaveBeenCalledTimes(1);
    await expect(canvas.getByRole('link', { name: 'Go to Wallet' })).toHaveAttribute('href', '/');
  },
};

export const NoAccess: Story = {
  args: { view: 'no-access', user: memberUser, permissions: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'No backoffice access', level: 1 }),
    ).toBeVisible();
    await expect(
      canvas.getByText('Your account does not have permission to open the SudoSOS backoffice.'),
    ).toBeVisible();
    await expect(canvas.queryByRole('navigation', { name: 'Backoffice navigation' })).toBeNull();
    await expect(canvas.getByRole('link', { name: 'Go to Wallet' })).toHaveAttribute('href', '/');
  },
};

export const EmptyLaunchpad: Story = {
  args: { view: 'ready', navItems: [], organs: SELLER_ORGANS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Backoffice', level: 1 })).toBeVisible();
    await expect(canvas.getByText('BAC')).toBeVisible();
    await expect(canvas.queryByText('OldComm')).toBeNull();
    await expect(canvas.getByTestId('backoffice-empty-card')).toBeVisible();
    const sidebarAside = within(canvas.getByRole('complementary'));
    const sidebar = within(canvas.getByRole('navigation', { name: 'Backoffice navigation' }));
    await expect(sidebar.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(sidebarAside.getByRole('link', { name: 'Go to Wallet' })).toHaveAttribute(
      'href',
      '/',
    );
    await expect(sidebar.queryByText('People & Access')).toBeNull();
  },
};

export const LoadedSuperAdmin: Story = {
  name: 'Loaded with slices: Super admin (all 6 domains)',
  args: { view: 'ready', navItems: ALL_DEMO_NAV_ITEMS, permissions: SUPER_ADMIN_PERMISSIONS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const sidebar = within(
      await canvas.findByRole('navigation', { name: 'Backoffice navigation' }),
    );
    for (const label of [
      'People & Access',
      'Catalog & Tills',
      'Money In',
      'Money Out',
      'Ledger & Accounting',
      'Operations',
    ]) {
      await expect(sidebar.getByText(label)).toBeVisible();
    }
    const page = document.documentElement;
    await expect(page.scrollHeight).toBe(page.clientHeight);
  },
};

export const Christmas: Story = { ...LoadedSuperAdmin, globals: { season: 'christmas' } };

export const ChristmasDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'christmas', mode: 'dark' },
};

export const Carnaval: Story = { ...LoadedSuperAdmin, globals: { season: 'carnaval' } };

export const CarnavalDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'carnaval', mode: 'dark' },
};

export const Valentine: Story = { ...LoadedSuperAdmin, globals: { season: 'valentine' } };

export const ValentineDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'valentine', mode: 'dark' },
};

export const GoodFriday: Story = { ...LoadedSuperAdmin, globals: { season: 'goodfriday' } };

export const GoodFridayDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'goodfriday', mode: 'dark' },
};

export const Easter: Story = { ...LoadedSuperAdmin, globals: { season: 'easter' } };

export const EasterDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'easter', mode: 'dark' },
};

export const KingsDay: Story = { ...LoadedSuperAdmin, globals: { season: 'kingsday' } };

export const KingsDayDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'kingsday', mode: 'dark' },
};

export const LiberationDay: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'liberationday' },
};

export const LiberationDayDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'liberationday', mode: 'dark' },
};

export const AscensionDay: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'ascension' },
};

export const AscensionDayDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'ascension', mode: 'dark' },
};

export const Halloween: Story = { ...LoadedSuperAdmin, globals: { season: 'halloween' } };

export const HalloweenDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'halloween', mode: 'dark' },
};

export const Sinterklaas: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'sinterklaas' },
};

export const SinterklaasDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'sinterklaas', mode: 'dark' },
};

export const ExamWeeks: Story = { ...LoadedSuperAdmin, globals: { season: 'exams' } };

export const ExamWeeksDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'exams', mode: 'dark' },
};

export const NewYear: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'newyear' },
};

export const NewYearDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'newyear', mode: 'dark' },
};

export const PiDay: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'piday' },
};

export const PiDayDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'piday', mode: 'dark' },
};

export const GewisBirthday: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'gewisbirthday' },
};

export const GewisBirthdayDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'gewisbirthday', mode: 'dark' },
};

export const IntroWeek: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'introweek' },
};

export const IntroWeekDark: Story = {
  ...LoadedSuperAdmin,
  globals: { season: 'introweek', mode: 'dark' },
};

export const ShortPageWithFullMenu: Story = {
  render: () => (
    <BackofficeShellFrame
      access={accessFor(adminUser, SUPER_ADMIN_PERMISSIONS)}
      currentPathname="/"
      maintenanceActive={false}
      navItems={ALL_DEMO_NAV_ITEMS}
      onRetryHydration={onRetryHydration}
      onSignOut={onSignOut}
      user={adminUser}
      view="ready"
    >
      <h1>Short page</h1>
    </BackofficeShellFrame>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const sidebar = await canvas.findByRole('navigation', { name: 'Backoffice navigation' });
    const page = document.documentElement;
    await expect(page.scrollHeight).toBe(page.clientHeight);
    await expect(sidebar.scrollHeight).toBeGreaterThan(sidebar.clientHeight);
    await expect(canvas.getByRole('complementary').getBoundingClientRect().bottom).toBe(
      canvas.getByRole('main').getBoundingClientRect().bottom,
    );
  },
};

export const LoadedSeller: Story = {
  name: 'Loaded with slices: Seller (organ scope)',
  args: {
    view: 'ready',
    user: sellerUser,
    navItems: ALL_DEMO_NAV_ITEMS,
    permissions: SELLER_PERMISSIONS,
    organs: SELLER_ORGANS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const sidebar = within(
      await canvas.findByRole('navigation', { name: 'Backoffice navigation' }),
    );
    await expect(sidebar.getByText('People & Access')).toBeVisible();
    await expect(sidebar.getByText('Catalog & Tills')).toBeVisible();
    await expect(sidebar.getByText('Ledger & Accounting')).toBeVisible();
    await expect(sidebar.queryByText('Money In')).toBeNull();
    await expect(sidebar.queryByText('Money Out')).toBeNull();
    await expect(sidebar.queryByText('Operations')).toBeNull();
    await expect(canvas.getByText('BAC')).toBeVisible();
    await expect(canvas.queryByText('OldComm')).toBeNull();
  },
};

export const LoadedNarrowRole: Story = {
  name: 'Loaded with slices: Narrow role (Invoices only)',
  args: {
    view: 'ready',
    user: memberUser,
    navItems: ALL_DEMO_NAV_ITEMS,
    permissions: NARROW_INVOICE_PERMISSIONS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const sidebar = within(
      await canvas.findByRole('navigation', { name: 'Backoffice navigation' }),
    );
    await expect(sidebar.getByText('Money In')).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Invoices' })).toBeVisible();
    await expect(sidebar.queryByText('People & Access')).toBeNull();
    await expect(sidebar.queryByText('Operations')).toBeNull();
  },
};

export const NormalLogin: Story = {
  render: () => (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-6">
        <BackofficeLoginPanel
          hasGewisSso
          maintenance={false}
          ssoButton={
            <Button className="w-full" size="lg">
              <GewisCrest className="h-5 w-auto" />
              Sign in with GEWIS
            </Button>
          }
        />
      </main>
      <BackofficeFooter />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Sign in to Backoffice', level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Sign in with GEWIS' })).toBeVisible();
    await expect(canvas.queryByText('Forgot your password?')).toBeNull();
    const toggle = canvas.getByRole('button', { name: 'Sign in with GEWIS LDAP' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(canvas.getByLabelText('GEWIS account name')).toBeVisible());
    await expect(canvas.getByRole('link', { name: 'Go to Wallet' })).toHaveAttribute('href', '/');
  },
};

export const MaintenanceLogin: Story = {
  render: () => (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-6">
        <BackofficeLoginPanel hasGewisSso={false} maintenance />
      </main>
      <BackofficeFooter />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('SudoSOS is in maintenance')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Sign in with GEWIS' })).toBeNull();
    await expect(canvas.getByLabelText('GEWIS account name')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(canvas.queryByRole('heading', { level: 2 })).toBeNull();
  },
};

export const UnconfiguredGewisWebLogin: Story = {
  render: () => (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-6">
        <BackofficeLoginPanel hasGewisSso={false} maintenance={false} />
      </main>
      <BackofficeFooter />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Sign in to Backoffice', level: 1 }),
    ).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Sign in with GEWIS' })).toBeNull();
    await expect(canvas.getByLabelText('GEWIS account name')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(canvas.queryByRole('heading', { level: 2 })).toBeNull();
  },
};

export const LayoutStabilityDesktop: Story = {
  name: 'Layout stability: Loading -> Loaded keeps position and size (desktop)',
  render: () => <StabilitySwapHarness />,
  play: async ({ canvasElement }) => assertLayoutStability(canvasElement),
};

export const LayoutStabilityPhone: Story = {
  name: 'Layout stability: Loading -> Loaded keeps position and size (phone)',
  globals: { viewport: { value: 'phone' } },
  render: () => <StabilitySwapHarness />,
  play: async ({ canvasElement }) => assertLayoutStability(canvasElement),
};

export const MaintenanceOverrideBanner: Story = {
  args: {
    view: 'ready',
    navItems: ALL_DEMO_NAV_ITEMS,
    permissions: SUPER_ADMIN_PERMISSIONS,
    maintenanceActive: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = await canvas.findByRole('status');
    await expect(status).toHaveTextContent('SudoSOS is in maintenance');
    await expect(status.closest('main')).toBeNull();
    await expect(canvas.getByRole('navigation', { name: 'Backoffice navigation' })).toBeVisible();
  },
};

export const MobileDrawer: Story = {
  name: 'Mobile drawer opens and returns focus on close (phone)',
  globals: { viewport: { value: 'phone' } },
  args: { view: 'ready', navItems: ALL_DEMO_NAV_ITEMS, permissions: SUPER_ADMIN_PERMISSIONS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByRole('button', { name: 'Open navigation' });
    await expect(trigger).toBeVisible();
    await userEvent.click(trigger);

    const dialog = await within(document.body).findByRole('dialog');
    await expect(within(dialog).getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(within(dialog).getByText('People & Access')).toBeVisible();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close navigation' }));
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull());
    await expect(trigger).toHaveFocus();
  },
};
