import type { UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { ledgerLocales } from '@sudosos/ledger';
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
import type { UserDetailTab } from '../hooks/users.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserDetailFrame, type UserDetailFrameProps } from './UserDetailView';

const i18n = createSudososI18n(ledgerLocales, {
  en: { users: en },
  nl: { users: nl },
});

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

function StoryRouter({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => <>{children}</>,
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

  return (
    <I18nextProvider i18n={i18n}>
      <div className="mx-auto max-w-5xl p-6">
        <RouterProvider router={router} />
      </div>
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
      <CardHeader className="pt-4 pb-3">
        <CardTitle>Profile &amp; settings</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 pb-4 sm:grid-cols-2">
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
    (Story) => (
      <StoryRouter>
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
    await expect(
      canvas.getByText('This account does not exist or has been deleted.'),
    ).toBeInTheDocument();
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
