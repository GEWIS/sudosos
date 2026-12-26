import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type BasePayoutRequestResponse,
  type PayoutRequestState,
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
import {
  MemberPayoutsDirectoryContent,
  type MemberPayoutsDirectoryContentProps,
} from '../components/MemberPayoutsDirectoryContent';
import { parseMemberPayoutsSearch } from '../hooks/member-payouts.pure';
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
  en: { 'member-payouts': en, ...shellLocale },
  nl: { 'member-payouts': nl, ...shellLocale },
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

function payout(
  id: number,
  status: PayoutRequestState,
  overrides: Partial<BasePayoutRequestResponse> = {},
): BasePayoutRequestResponse {
  return {
    id,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-02T12:00:00.000Z',
    requestedBy: { id: 10 + id, firstName: 'Bram', lastName: `Member ${id}` },
    approvedBy:
      status === 'APPROVED' ? { id: 2, firstName: 'Ada', lastName: 'Admin' } : undefined,
    amount: { amount: id * 1500, currency: 'EUR', precision: 2 },
    closeAccount: false,
    status,
    ...overrides,
  };
}

const PAYOUTS: BasePayoutRequestResponse[] = [
  payout(1, 'CREATED'),
  payout(2, 'APPROVED'),
  payout(3, 'DENIED'),
  payout(4, 'CANCELLED'),
];

const TRAIL = [{ label: 'Member payouts', to: '/member-payouts' }];

const onSearchChange = fn();
const onClearFilters = fn();
const onRetry = fn();
const onNewPayout = fn();
const onSelectPayout = fn();

function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const list = createRoute({
      getParentRoute: () => root,
      path: '/member-payouts',
      component: () => children,
    });
    const detail = createRoute({
      getParentRoute: () => root,
      path: '/member-payouts/$payoutId',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([list, detail]),
      history: createMemoryHistory({ initialEntries: ['/member-payouts'] }),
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

function StabilitySwapHarness(props: MemberPayoutsDirectoryContentProps) {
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
      <MemberPayoutsDirectoryContent
        {...props}
        payouts={loaded ? PAYOUTS : []}
        state={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? PAYOUTS.length : 0}
      />
    </div>
  );
}

const meta: Meta<typeof MemberPayoutsDirectoryContent> = {
  title: 'Backoffice/MemberPayouts/Directory',
  component: MemberPayoutsDirectoryContent,
  decorators: [
    (Story, context) => (
      <RoutedStory>
        {context.parameters.shellFrame ? (
          <BackofficeShellFrame
            access={SHELL_ACCESS}
            currentPathname="/member-payouts"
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
    payouts: PAYOUTS,
    totalCount: PAYOUTS.length,
    search: parseMemberPayoutsSearch({}),
    canList: true,
    canCreate: true,
    trail: TRAIL,
    onSearchChange,
    onClearFilters,
    onRetry,
    onNewPayout,
    onSelectPayout,
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'SDS-PR-0001' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'New payout request' })).toBeVisible();
  },
};

export const Loading: Story = {
  args: {
    state: 'loading',
    payouts: [],
    totalCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('member-payouts-directory-card')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(await canvas.findByTestId('member-payouts-directory-card-loading')).toBeVisible();
  },
};

export const Empty: Story = {
  args: {
    state: 'loaded',
    payouts: [],
    totalCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No member payout requests yet.')).toBeVisible();
  },
};

export const EmptyFiltered: Story = {
  args: {
    state: 'loaded',
    payouts: [],
    totalCount: 0,
    search: parseMemberPayoutsSearch({ status: ['DENIED'] }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('No payout requests match the current filters.'),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  args: {
    state: 'error',
    payouts: [],
    totalCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not load member payout requests.',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const NoAccess: Story = {
  args: {
    canList: false,
    canCreate: false,
    payouts: [],
    totalCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No access to member payouts')).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  parameters: { shellFrame: true },
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('member-payouts-directory-card-loading')).toBeVisible();
    const boxes = () =>
      [
        canvas.getByRole('heading', { name: 'Member payouts', level: 1 }),
        canvas.getByTestId('member-payouts-filters-card'),
        canvas.getByTestId('member-payouts-directory-card'),
      ].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'SDS-PR-0001' })).toBeVisible();

    await expect(boxes()).toEqual(before);
  },
};
