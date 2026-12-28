import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type SessionUser,
  type UserResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { ledgerLocales, type LedgerEntry } from '@sudosos/ledger';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Money,
} from '@sudosos/ui';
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
import { expect, fn, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import { UserLedgerCard } from '../components/UserLedgerTab';
import type { UserDetailTab } from '../hooks/users.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserDetailFrame, type UserDetailFrameProps } from './UserDetailView';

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

const i18n = createSudososI18n(authLocales, ledgerLocales, {
  en: { users: en, ...shellLocale },
  nl: { users: nl, ...shellLocale },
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

const memberUser: UserResponse = {
  id: 42,
  firstName: 'Ada',
  lastName: 'Lovelace',
  nickname: 'Countess',
  email: 'ada@gewis.nl',
  type: 'MEMBER',
  active: true,
  deleted: false,
  ofAge: true,
  canGoIntoDebt: true,
  extensiveDataProcessing: true,
  tosRequired: true,
  acceptedToS: 'ACCEPTED',
  memberId: 7702,
};

const localUser: UserResponse = {
  id: 43,
  firstName: 'Grace',
  lastName: 'Hopper',
  email: 'grace@sudosos.nl',
  type: 'LOCAL_USER',
  active: true,
  deleted: false,
  ofAge: true,
  canGoIntoDebt: false,
  extensiveDataProcessing: false,
  tosRequired: true,
  acceptedToS: 'ACCEPTED',
  expiryDate: '2027-06-01T00:00:00.000Z',
};

const organUser: UserResponse = {
  id: 10,
  firstName: 'BAC',
  lastName: '',
  email: '',
  type: 'ORGAN',
  active: true,
  deleted: false,
  ofAge: false,
  canGoIntoDebt: false,
  tosRequired: false,
  acceptedToS: 'NOT_REQUIRED',
  productSelfService: true,
};

function StoryRouter({
  children,
  shellFrame = false,
}: {
  children: ReactNode;
  shellFrame?: boolean;
}) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () =>
        shellFrame ? (
          <BackofficeShellFrame
            access={SHELL_ACCESS}
            currentPathname="/users/42"
            maintenanceActive={false}
            navItems={[]}
            onRetryHydration={() => {}}
            onSignOut={() => {}}
            user={SHELL_USER}
            view="ready"
          >
            {children}
          </BackofficeShellFrame>
        ) : (
          <>{children}</>
        ),
    });
    const users = createRoute({
      getParentRoute: () => root,
      path: '/users',
      component: () => <>{children}</>,
    });
    return createRouter({
      routeTree: root.addChildren([index, users]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });

  const routed = <RouterProvider router={router} />;

  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        {shellFrame ? routed : <div className="mx-auto max-w-5xl p-6">{routed}</div>}
      </SudososApiProvider>
    </I18nextProvider>
  );
}

function SampleBalanceCard({ cents }: { cents: number }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Balance</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium tracking-[0.02em] text-muted-foreground">
              Current balance
            </p>
            <div className="flex h-9 items-center">
              <Money
                cents={cents}
                className="text-3xl font-bold leading-9 tracking-[-0.03em] tabular-nums"
                locale="en"
              />
            </div>
          </div>
          <div className="flex min-h-5 items-center justify-between gap-4 text-sm leading-5">
            <span className="text-muted-foreground">Last purchase</span>
            <span className="text-right tabular-nums text-foreground">12 Nov 2026</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function SampleOverviewCard({ user }: { user: UserResponse }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Profile &amp; settings</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 pb-5 sm:grid-cols-2">
        <div className="flex h-9 items-center rounded-lg border border-border px-3 text-sm">
          {user.firstName}
        </div>
        <div className="flex h-9 items-center rounded-lg border border-border px-3 text-sm">
          {user.lastName || '-'}
        </div>
        <div className="flex h-9 items-center rounded-lg border border-border px-3 text-sm">
          {user.email || '-'}
        </div>
        <div className="flex h-9 items-center rounded-lg border border-border px-3 text-sm">
          <Badge variant={user.active ? 'success' : 'neutral'}>
            {user.active ? 'Active' : 'Inactive'}
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}

function StatefulFrame(props: UserDetailFrameProps) {
  const [tab, setTab] = useState<UserDetailTab>(props.activeTab ?? 'overview');
  return <UserDetailFrame {...props} activeTab={tab} onTabChange={setTab} />;
}

const meta: Meta<typeof UserDetailFrame> = {
  title: 'Backoffice/Users/UserDetail',
  component: UserDetailFrame,
  decorators: [
    (Story, context) => (
      <StoryRouter shellFrame={Boolean(context.parameters.shellFrame)}>
        <Story />
      </StoryRouter>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  args: {
    onRetry: fn(),
    onTabChange: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof UserDetailFrame>;

export const Loading: Story = {
  args: {
    state: 'loading',
    canReadBalance: true,
  },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('user-detail-skeleton')).toBeInTheDocument();
    await expect(canvas.getByRole('link', { name: 'Users' })).toBeInTheDocument();
  },
};

export const Failed: Story = {
  args: {
    state: 'failed',
  },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('Could not load this account. Check your connection and try again.'),
    ).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  },
};

export const NotFound: Story = {
  args: {
    state: 'notFound',
  },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Account not found' })).toBeInTheDocument();
    await expect(canvas.getByText('This account does not exist.')).toBeInTheDocument();
  },
};

export const LoadedMember: Story = {
  render: (args) => (
    <StatefulFrame
      {...args}
      balanceSlot={<SampleBalanceCard cents={750} />}
      canReadBalance
      canReadLedger
      canShowAccessTab
      overviewSlot={<SampleOverviewCard user={memberUser} />}
      state="ready"
      user={memberUser}
    />
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Ada "Countess" Lovelace', level: 1 }),
    ).toBeInTheDocument();
    await expect(canvas.getByText('m7702')).toBeInTheDocument();
    await expect(canvas.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    await expect(canvas.getByRole('tab', { name: 'Ledger' })).toBeInTheDocument();
    await expect(canvas.getByRole('tab', { name: 'Access & credentials' })).toBeInTheDocument();
    await expect(canvas.queryByRole('tab', { name: 'Members' })).toBeNull();
  },
};

export const LoadedOrgan: Story = {
  render: (args) => (
    <StatefulFrame
      {...args}
      balanceSlot={<SampleBalanceCard cents={25000} />}
      canReadBalance
      canReadLedger
      canShowAccessTab
      overviewSlot={<SampleOverviewCard user={organUser} />}
      state="ready"
      user={organUser}
    />
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'BAC', level: 1 })).toBeInTheDocument();
    await expect(canvas.getByRole('tab', { name: 'Members' })).toBeInTheDocument();
  },
};

export const LoadingMatchesLoadedGeometry: Story = {
  parameters: { a11y: { test: 'off' } },
  render: () => (
    <div className="grid gap-10">
      <div data-testid="state-loading">
        <UserDetailFrame canReadBalance state="loading" />
      </div>
      <div data-testid="state-loaded">
        <UserDetailFrame
          balanceSlot={<SampleBalanceCard cents={1250} />}
          canReadBalance
          canReadLedger
          canShowAccessTab
          overviewSlot={<SampleOverviewCard user={localUser} />}
          state="ready"
          user={localUser}
        />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    const loadingBox = canvas.getByTestId('state-loading');
    const loadedBox = canvas.getByTestId('state-loaded');
    const rect = (el: Element) => el.getBoundingClientRect();

    const loadingRoot = within(loadingBox).getByTestId('user-detail-root');
    const loadedRoot = within(loadedBox).getByTestId('user-detail-root');
    await expect(rect(loadingRoot).width).toBeCloseTo(rect(loadedRoot).width, 0);
    await expect(rect(loadingRoot).left).toBeCloseTo(rect(loadedRoot).left, 0);

    const loadingHeader = within(loadingBox).getByRole('heading', { level: 1 });
    const loadedHeader = within(loadedBox).getByRole('heading', { level: 1 });
    await expect(rect(loadingHeader).top - rect(loadingRoot).top).toBeCloseTo(
      rect(loadedHeader).top - rect(loadedRoot).top,
      0,
    );
    await expect(rect(loadingHeader).height).toBeCloseTo(rect(loadedHeader).height, 0);

    const loadingBadges = within(loadingBox).getByTestId('user-detail-badges');
    const loadedBadges = within(loadedBox).getByTestId('user-detail-badges');
    await expect(rect(loadingBadges).top - rect(loadingRoot).top).toBeCloseTo(
      rect(loadedBadges).top - rect(loadedRoot).top,
      0,
    );
    await expect(rect(loadingBadges).height).toBeCloseTo(rect(loadedBadges).height, 0);

    const loadingBalance = within(loadingBox).getByTestId('user-detail-balance');
    const loadedBalance = within(loadedBox).getByTestId('user-detail-balance');
    await expect(rect(loadingBalance).top - rect(loadingRoot).top).toBeCloseTo(
      rect(loadedBalance).top - rect(loadedRoot).top,
      0,
    );
    await expect(rect(loadingBalance).height).toBeCloseTo(rect(loadedBalance).height, 0);

    const loadingTabs = within(loadingBox).getByTestId('user-detail-tabs');
    const loadedTabs = within(loadedBox).getByTestId('user-detail-tabs');
    await expect(rect(loadingTabs).top - rect(loadingRoot).top).toBeCloseTo(
      rect(loadedTabs).top - rect(loadedRoot).top,
      0,
    );
    await expect(rect(loadingTabs).height).toBeCloseTo(rect(loadedTabs).height, 0);
  },
};

const MANY_LEDGER_ENTRIES: LedgerEntry[] = Array.from({ length: 20 }, (_, index) => {
  const id = 1000 + index;
  const amount = ((index % 5) + 1) * 150;
  const day = String(20 - Math.floor(index / 4)).padStart(2, '0');
  const hour = String(20 - (index % 4)).padStart(2, '0');
  const date = `2026-11-${day}T${hour}:15:00.000Z`;
  return {
    key: `transaction-${id}`,
    kind: 'purchase',
    cents: -amount,
    date,
    pointOfSale: 'Borrel Bar',
    record: {
      id,
      version: 1,
      createdAt: date,
      updatedAt: date,
      from: { id: memberUser.id, firstName: memberUser.firstName, lastName: memberUser.lastName },
      pointOfSale: { id: 1, revision: 1, name: 'Borrel Bar', useAuthentication: false },
      value: { amount, currency: 'EUR', precision: 2 },
      paidByTerminal: false,
    },
  };
});

export const DesktopLedgerShellFit: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen', shellFrame: true },
  render: (args) => (
    <UserDetailFrame
      {...args}
      activeTab="ledger"
      canReadBalance
      canReadLedger
      canShowAccessTab
      ledgerSlot={
        <UserLedgerCard
          entries={MANY_LEDGER_ENTRIES}
          month=""
          onChangeMonth={fn()}
          onChangePage={fn()}
          onOpen={fn()}
          onRetry={fn()}
          page={1}
          state="loaded"
          totalCount={60}
        />
      }
      state="ready"
      user={memberUser}
    />
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('user-ledger-card')).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const main = canvasElement.querySelector('main');
    await expect(main).not.toBeNull();
    await expect(main!.scrollHeight).toBeLessThanOrEqual(main!.clientHeight);
    const scrollBody = canvas.getByTestId('user-ledger-scroll');
    await expect(scrollBody.scrollHeight).toBeGreaterThan(scrollBody.clientHeight);
    await expect(scrollBody.scrollWidth).toBeLessThanOrEqual(scrollBody.clientWidth);
  },
};

export const TabletLedgerShellFit: Story = {
  ...DesktopLedgerShellFit,
  globals: { viewport: { value: 'tablet' } },
};
