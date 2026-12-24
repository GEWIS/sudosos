import {
  createSudososQueryClient,
  SudososApiProvider,
  type PayoutRequestResponse,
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
import {
  MemberPayoutDetailContent,
  type MemberPayoutDetailContentProps,
  type MemberPayoutDetailReadyProps,
} from '../components/MemberPayoutDetailContent';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n(authLocales, {
  en: { 'member-payouts': en },
  nl: { 'member-payouts': nl },
});

const TRAIL = [{ label: 'Member payouts', to: '/member-payouts' }];

const PENDING_PAYOUT: PayoutRequestResponse = {
  id: 12,
  createdAt: '2026-03-01T12:00:00.000Z',
  updatedAt: '2026-03-01T12:00:00.000Z',
  requestedBy: { id: 7, firstName: 'Bram', lastName: 'van den Berg' },
  amount: { amount: 2500, currency: 'EUR', precision: 2 },
  status: 'CREATED',
  bankAccountName: 'B. van den Berg',
  bankAccountNumber: 'NL22ABNA0528195913',
  closeAccount: false,
  statuses: [
    {
      id: 1,
      createdAt: '2026-03-01T12:00:00.000Z',
      updatedAt: '2026-03-01T12:00:00.000Z',
      state: 'CREATED',
      changedBy: { id: 7, firstName: 'Bram', lastName: 'van den Berg' },
    },
  ],
};

const APPROVED_PAYOUT: PayoutRequestResponse = {
  ...PENDING_PAYOUT,
  id: 13,
  status: 'APPROVED',
  approvedBy: { id: 2, firstName: 'Ada', lastName: 'Admin' },
  updatedAt: '2026-03-02T14:30:00.000Z',
  statuses: [
    ...PENDING_PAYOUT.statuses,
    {
      id: 2,
      createdAt: '2026-03-02T14:30:00.000Z',
      updatedAt: '2026-03-02T14:30:00.000Z',
      state: 'APPROVED',
      changedBy: { id: 2, firstName: 'Ada', lastName: 'Admin' },
    },
  ],
};

const DENIED_PAYOUT: PayoutRequestResponse = {
  ...PENDING_PAYOUT,
  id: 14,
  status: 'DENIED',
  updatedAt: '2026-03-02T15:00:00.000Z',
  statuses: [
    ...PENDING_PAYOUT.statuses,
    {
      id: 3,
      createdAt: '2026-03-02T15:00:00.000Z',
      updatedAt: '2026-03-02T15:00:00.000Z',
      state: 'DENIED',
      changedBy: { id: 2, firstName: 'Ada', lastName: 'Admin' },
    },
  ],
};

const INACTIVE_REQUESTER: UserResponse = {
  id: 7,
  firstName: 'Bram',
  lastName: 'van den Berg',
  type: 'MEMBER',
  active: false,
  deleted: false,
  ofAge: true,
  canGoIntoDebt: false,
  tosRequired: true,
  extensiveDataProcessing: false,
};

const DELETED_REQUESTER: UserResponse = {
  ...INACTIVE_REQUESTER,
  deleted: true,
};

const onAction = fn(async () => null);
const onDownloadPdf = fn(async () => undefined);
const onRetry = fn();

const BASE_READY: MemberPayoutDetailReadyProps = {
  state: 'ready',
  payout: PENDING_PAYOUT,
  trail: TRAIL,
  canUpdateAll: true,
  canUpdateOwn: false,
  isOwnRequest: false,
  canReadUser: true,
  requesterAccount: INACTIVE_REQUESTER,
  busyAction: null,
  actionError: null,
  pdf: { download: onDownloadPdf, pending: false, error: null },
  onAction,
};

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
    const user = createRoute({
      getParentRoute: () => root,
      path: '/users/$userId',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([list, detail, user]),
      history: createMemoryHistory({ initialEntries: ['/member-payouts/12'] }),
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

function DetailStoryFrame({ props }: { props: MemberPayoutDetailContentProps }) {
  return <MemberPayoutDetailContent {...props} />;
}

function DetailStabilityHarness() {
  const [loaded, setLoaded] = useState(false);
  return (
    <div>
      <button
        className="sr-only"
        data-testid="toggle-detail-loaded"
        onClick={() => setLoaded(true)}
        type="button"
      >
        Toggle loaded
      </button>
      {loaded ? (
        <MemberPayoutDetailContent {...BASE_READY} />
      ) : (
        <MemberPayoutDetailContent state="loading" trail={TRAIL} />
      )}
    </div>
  );
}

const meta: Meta<typeof DetailStoryFrame> = {
  title: 'Backoffice/MemberPayouts/Detail',
  component: DetailStoryFrame,
  decorators: [
    (Story) => (
      <RoutedStory>
        <div className="mx-auto max-w-5xl p-6">
          <Story />
        </div>
      </RoutedStory>
    ),
  ],
  globals: { viewport: { value: 'desktop' } },
  args: { props: BASE_READY },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'SDS-PR-0012' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Approve payout' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Deny payout' })).toBeEnabled();
  },
};

export const NothingToPayOut: Story = {
  args: {
    props: {
      ...BASE_READY,
      payout: { ...PENDING_PAYOUT, amount: { amount: -833, currency: 'EUR', precision: 2 } },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(/This account has no positive balance to pay out/),
    ).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Approve payout' })).not.toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Deny payout' })).toBeEnabled();
  },
};

export const ClosesAccount: Story = {
  args: {
    props: {
      ...BASE_READY,
      payout: { ...PENDING_PAYOUT, closeAccount: true },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Approve payout' }));
    const dialog = within(await within(document.body).findByRole('dialog'));
    await expect(dialog.getByText('This also closes the account.')).toBeInTheDocument();
  },
};

function AmountChangedHarness() {
  const [amountCents, setAmountCents] = useState(2500);
  return (
    <MemberPayoutDetailContent
      {...BASE_READY}
      onAction={async () => {
        setAmountCents(1500);
        return 'amountChanged';
      }}
      payout={{ ...PENDING_PAYOUT, amount: { ...PENDING_PAYOUT.amount, amount: amountCents } }}
    />
  );
}

export const AmountChanged: Story = {
  render: () => <AmountChangedHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Approve payout' }));
    const dialog = within(await within(document.body).findByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Confirm approval' }));
    await expect(await dialog.findByText(/The balance changed/)).toBeInTheDocument();
    await expect(dialog.getByRole('button', { name: 'Confirm approval' })).toBeEnabled();
  },
};

export const DeletedRequester: Story = {
  args: {
    props: {
      ...BASE_READY,
      requesterAccount: DELETED_REQUESTER,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Deleted')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Approve payout' })).not.toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Deny payout' })).toBeEnabled();
  },
};

export const Approved: Story = {
  args: {
    props: {
      ...BASE_READY,
      payout: APPROVED_PAYOUT,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Download PDF' })).toBeEnabled();
    await expect(canvas.queryByRole('button', { name: 'Approve payout' })).not.toBeInTheDocument();
  },
};

export const Denied: Story = {
  args: {
    props: {
      ...BASE_READY,
      payout: DENIED_PAYOUT,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('by Ada Admin')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: {
    props: {
      state: 'loading',
      trail: TRAIL,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('member-payout-detail-loading')).toHaveAttribute(
      'aria-busy',
      'true',
    );
  },
};

export const NotFound: Story = {
  args: {
    props: {
      state: 'notFound',
      trail: TRAIL,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('This payout request does not exist or the link is invalid.'),
    ).toBeVisible();
  },
};

export const NoAccess: Story = {
  args: {
    props: {
      state: 'noAccess',
      trail: TRAIL,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No access to member payouts')).toBeVisible();
  },
};

export const Failed: Story = {
  args: {
    props: {
      state: 'failed',
      trail: TRAIL,
      onRetry,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const LoadingToLoadedStability: Story = {
  render: () => <DetailStabilityHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('member-payout-detail-loading')).toBeVisible();
    const cardLeftAndWidth = () =>
      [
        canvas.getByTestId('payout-transfer-card'),
        canvas.getByTestId('payout-requester-card'),
      ].map((element) => {
        const { left, top, width } = element.getBoundingClientRect();
        return [left, top, width].map(Math.round);
      });
    const before = cardLeftAndWidth();

    await userEvent.click(canvas.getByTestId('toggle-detail-loaded'));
    await expect(await canvas.findByRole('heading', { name: 'SDS-PR-0012' })).toBeVisible();

    await expect(cardLeftAndWidth()).toEqual(before);
  },
};
