import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  PointOfSaleDetailContent,
  type PointOfSaleDetailContentProps,
} from '../components/PointOfSaleDetailContent';
import { PosAssociatesTab, type PosAssociatesTabProps } from '../components/PosAssociatesTab';
import { PosOverviewTab, type PosOverviewTabProps } from '../components/PosOverviewTab';
import {
  PosTransactionDialog,
  type PosTransactionDialogProps,
} from '../components/PosTransactionDialog';
import { PosTransactionsTab, type PosTransactionsTabProps } from '../components/PosTransactionsTab';
import {
  ASSOCIATES,
  openedDialog,
  POINT_OF_SALE,
  PosShellStoryFrame,
  PosStoryFrame,
  RECEIPT,
  ROLES,
  STOCKED_POINT_OF_SALE,
  storyI18n,
  stubContainers,
  TRANSACTIONS,
} from './story-support';

const SEARCH = { tab: 'overview', tpage: 1, open: [] } as const;

const onRetry = fn();
const onSave = fn(async () => undefined);
const onUnpair = fn(async () => undefined);
const onDelete = fn(async () => undefined);

const OVERVIEW: PosOverviewTabProps = {
  pointOfSale: POINT_OF_SALE,
  canEdit: true,
  canOpenUsers: true,
  canListContainers: true,
  canOpenProducts: true,
  canEditContainer: () => true,
  openContainerIds: [],
  onToggleContainer: fn(),
  canPickRoles: true,
  rolesState: 'loaded',
  roles: ROLES,
  trail: [],
  isSaving: false,
  isDeleting: false,
  onSave,
};

const PAGE: Partial<PointOfSaleDetailContentProps> = {
  canEdit: true,
  canDelete: true,
  isSaving: false,
  isDeleting: false,
  isUnpairing: false,
  onUnpair,
  onDelete,
};

const ASSOCIATES_TAB: PosAssociatesTabProps = {
  state: 'loaded',
  associates: ASSOCIATES,
  cashierRoleNames: ['Bartender'],
  selfService: false,
  canSeeEmail: true,
  canOpenUsers: true,
  trail: [],
  onRetry,
};

const TRANSACTIONS_TAB: PosTransactionsTabProps = {
  state: 'loaded',
  transactions: TRANSACTIONS,
  totalCount: TRANSACTIONS.length,
  page: 1,
  tillUserId: POINT_OF_SALE.user.id,
  canOpenUsers: true,
  trail: [],
  onOpen: fn(),
  onPageChange: fn(),
  onRetry,
};

const TRANSACTION_DIALOG: PosTransactionDialogProps = {
  transactionId: RECEIPT.id,
  state: 'loaded',
  transaction: RECEIPT,
  tillUserId: POINT_OF_SALE.user.id,
  canOpenUsers: true,
  trail: [],
  onClose: fn(),
  onRetry,
};

function openTransaction(
  patch: Partial<PosTransactionDialogProps> = {},
): Partial<PointOfSaleDetailContentProps> {
  return {
    search: { ...SEARCH, tab: 'transactions', transaction: RECEIPT.id },
    renderTab: () => (
      <>
        <PosTransactionsTab {...TRANSACTIONS_TAB} />
        <PosTransactionDialog {...TRANSACTION_DIALOG} {...patch} />
      </>
    ),
  };
}

function overview(
  patch: Partial<PosOverviewTabProps> = {},
  page: Partial<PointOfSaleDetailContentProps> = {},
): Partial<PointOfSaleDetailContentProps> {
  const props = { ...OVERVIEW, ...patch };
  return {
    ...page,
    canEdit: props.canEdit,
    isSaving: props.isSaving,
    pointOfSale: props.pointOfSale,
    renderTab: (_tab, _trail, deleting) => <PosOverviewTab {...props} isDeleting={deleting} />,
  };
}

function associates(
  patch: Partial<PosAssociatesTabProps> = {},
): Partial<PointOfSaleDetailContentProps> {
  return {
    search: { ...SEARCH, tab: 'associates' },
    renderTab: () => <PosAssociatesTab {...ASSOCIATES_TAB} {...patch} />,
  };
}

function transactions(
  patch: Partial<PosTransactionsTabProps> = {},
): Partial<PointOfSaleDetailContentProps> {
  return {
    search: { ...SEARCH, tab: 'transactions' },
    renderTab: () => <PosTransactionsTab {...TRANSACTIONS_TAB} {...patch} />,
  };
}

const meta: Meta<typeof PointOfSaleDetailContent> = {
  title: 'Backoffice/PointsOfSale/Detail',
  component: PointOfSaleDetailContent,
  decorators: [
    (Story, context) =>
      context.parameters.shellFrame ? (
        <PosShellStoryFrame maintenanceActive={Boolean(context.parameters.maintenanceActive)}>
          <Story />
        </PosShellStoryFrame>
      ) : (
        <PosStoryFrame>
          <Story />
        </PosStoryFrame>
      ),
  ],
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    search: SEARCH,
    tabs: ['overview', 'associates', 'transactions'],
    onTabChange: fn(),
    onRetry,
    ...PAGE,
    ...overview(),
  },
  beforeEach: async () => {
    onRetry.mockClear();
    onSave.mockClear();
    onUnpair.mockClear();
    onDelete.mockClear();
    await storyI18n.changeLanguage('en');
    return stubContainers();
  },
};

export default meta;
type Story = StoryObj<typeof PointOfSaleDetailContent>;

export const Loading: Story = { args: { state: 'loading', pointOfSale: undefined } };

export const NotFound: Story = {
  args: { state: 'not-found', pointOfSale: undefined },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Point of sale not found')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', pointOfSale: undefined },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Follows the owner, now Grolsch green.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Add container' }));
    const dialog = await openedDialog();
    await userEvent.click(await dialog.findByRole('checkbox', { name: 'Soft drinks' }));
    await userEvent.type(dialog.getByRole('searchbox'), 'soft{Enter}');
    await userEvent.click(dialog.getAllByRole('button', { name: 'Done' }).at(-1)!);
    await waitFor(() => expect(within(document.body).queryByRole('dialog')).toBeNull());

    await userEvent.click(canvas.getByRole('checkbox', { name: 'Event volunteer' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Save changes' }));
    await expect(onSave).toHaveBeenCalledWith({
      revision: 3,
      name: 'Borrel Bar',
      useAuthentication: false,
      containers: [1, 2, 3],
      cashierRoleIds: [5, 6],
    });
    await expect(await canvas.findByText('Point of sale saved.')).toBeVisible();
  },
};

export const ContainerOpened: Story = {
  args: overview({ pointOfSale: STOCKED_POINT_OF_SALE, openContainerIds: [1] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'Pilsner' })).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /^Beer and cider BAC 2 products/ }),
    ).toHaveAttribute('aria-expanded', 'true');
  },
};

export const ContainersOfOthers: Story = {
  args: overview({ pointOfSale: STOCKED_POINT_OF_SALE, canEditContainer: (id) => id === 10 }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'Edit Beer and cider' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'View Snacks' })).toBeVisible();
  },
};

export const ContainerOpenedOnPhone: Story = {
  ...ContainerOpened,
  globals: { viewport: { value: 'phone' }, mode: 'dark' },
};

export const CardTitlesLineUp: Story = {
  play: async ({ canvas }) => {
    const containers = await canvas.findByRole('heading', { name: /^Containers/ });
    const settings = canvas.getByRole('heading', { name: 'Settings' });
    const middle = (element: HTMLElement) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    await expect(Math.abs(middle(containers) - middle(settings))).toBeLessThanOrEqual(1);
  },
};

export const SettingsStayBelowTopBar: Story = {
  parameters: { layout: 'fullscreen', shellFrame: true },
  args: overview({
    pointOfSale: {
      ...POINT_OF_SALE,
      containers: Array.from({ length: 40 }, (_, index) => ({
        ...POINT_OF_SALE.containers[0]!,
        id: index + 1,
        name: `Container ${index + 1}`,
      })),
    },
  }),
  play: async ({ canvas }) => {
    const settings = await canvas.findByTestId('pos-settings');
    const topBar = canvas.getAllByRole('banner')[0]!;
    const main = canvas.getByRole('main');
    const restingTop = settings.getBoundingClientRect().top;
    main.scrollTop = 600;
    await waitFor(() => expect(settings.getBoundingClientRect().top).toBeLessThan(restingTop));
    await expect(main.scrollTop).toBe(600);
    await expect(window.scrollY).toBe(0);
    await expect(settings.getBoundingClientRect().top).toBeGreaterThan(
      topBar.getBoundingClientRect().bottom,
    );
  },
};

export const SelfService: Story = {
  args: overview({ pointOfSale: { ...POINT_OF_SALE, useAuthentication: true, theme: null } }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/only apply in cashier mode/)).toBeVisible();
    await expect(canvas.queryByRole('checkbox', { name: 'Bartender' })).toBeNull();
    await expect(canvas.getByText('Self-service tills show SudoSOS red.')).toBeVisible();
  },
};

export const OwnTheme: Story = {
  args: overview({
    pointOfSale: {
      ...POINT_OF_SALE,
      useAuthentication: true,
      theme: 'ivv-navy',
      themeOverride: 'ivv-navy',
    },
  }),
  play: async ({ canvas }) => {
    const theme = await canvas.findByRole('combobox', { name: 'Theme' });
    await expect(theme).toHaveTextContent('IVV navy');
    await expect(canvas.getByText('Only applies to this point of sale.')).toBeVisible();
    await userEvent.click(theme);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'Boom mango' }),
    );
    await expect(theme).toHaveTextContent('Boom mango');
    await userEvent.click(canvas.getByRole('button', { name: 'Save changes' }));
    await expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeOverride: 'boom-mango' }),
    );
    await userEvent.click(theme);
    await userEvent.click(await within(document.body).findByRole('option', { name: 'Automatic' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Save changes' }));
    await expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeOverride: null }),
    );
  },
};

export const NothingToSell: Story = {
  args: overview({
    pointOfSale: { ...POINT_OF_SALE, containers: [], cashierRoles: [] },
    roles: [],
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('This point of sale has nothing to sell yet.')).toBeVisible();
    await expect(canvas.getByText('There are no custom roles yet.')).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: {
    ...overview({
      canEdit: false,
      canOpenUsers: false,
      canPickRoles: false,
      canListContainers: false,
      canOpenProducts: false,
    }),
    canDelete: false,
    tabs: ['overview', 'associates'],
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Beer and cider')).toBeVisible();
    await expect(canvas.getByText('Grolsch green')).toBeVisible();
    await expect(canvas.queryByRole('combobox')).toBeNull();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const NarrowEditor: Story = {
  args: overview({ canPickRoles: false, canListContainers: false }, { canDelete: false }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/permission to change cashier roles/)).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Remove Snacks' })).toBeVisible();
  },
};

async function openUnpairDialog(canvas: ReturnType<typeof within>) {
  await userEvent.click(await canvas.findByRole('button', { name: 'Unpair all devices' }));
  return openedDialog();
}

export const UnpairConfirmation: Story = {
  play: async ({ canvas }) => {
    const dialog = await openUnpairDialog(canvas);
    await expect(dialog.getByText('Unpair all devices from Borrel Bar?')).toBeVisible();
    await expect(dialog.getByText(/The point of sale itself stays/)).toBeVisible();
    await expect(onUnpair).not.toHaveBeenCalled();
  },
};

export const UnpairConfirmationOnPhoneInDutch: Story = {
  globals: { viewport: { value: 'phone' }, mode: 'dark' },
  beforeEach: async () => {
    await storyI18n.changeLanguage('nl');
  },
  play: async ({ canvas }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Alle apparaten ontkoppelen' }),
    );
    const dialog = await openedDialog();
    await expect(dialog.getByRole('button', { name: 'Alles ontkoppelen' })).toBeVisible();
  },
};

export const Unpaired: Story = {
  play: async ({ canvas }) => {
    const dialog = await openUnpairDialog(canvas);
    await userEvent.click(dialog.getByRole('button', { name: 'Unpair all' }));
    await expect(await canvas.findByText('All devices are unpaired.')).toBeVisible();
    await expect(onUnpair).toHaveBeenCalledOnce();
  },
};

export const Unpairing: Story = {
  args: overview({}, { isUnpairing: true }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('button', { name: 'Unpair all devices' }),
    ).toBeDisabled();
  },
};

export const UnpairFailed: Story = {
  args: overview({}, { onUnpair: () => Promise.reject(new Error('offline')) }),
  play: async ({ canvas }) => {
    const dialog = await openUnpairDialog(canvas);
    await userEvent.click(dialog.getByRole('button', { name: 'Unpair all' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Something went wrong.');
  },
};

export const RolesFailed: Story = {
  args: overview({ rolesState: 'error', roles: [] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load roles.');
    await expect(canvas.getByText('Bartender')).toBeVisible();
  },
};

export const RolesLoading: Story = { args: overview({ rolesState: 'loading', roles: [] }) };

export const DarkDutch: Story = {
  globals: { mode: 'dark' },
  beforeEach: async () => {
    await storyI18n.changeLanguage('nl');
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: 'Instellingen' })).toBeVisible();
  },
};

export const Phone: Story = { globals: { viewport: { value: 'phone' } } };

export const Associates: Story = {
  args: associates(),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'Casper Cashier' })).toBeVisible();
    await expect(canvas.getByText('mila@example.test')).toBeVisible();
  },
};

export const AssociatesWithoutUserAccess: Story = {
  args: associates({
    canOpenUsers: false,
    canSeeEmail: false,
    cashierRoleNames: [],
    associates: { ...ASSOCIATES, cashiers: [] },
    selfService: true,
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Mila Member')).toBeVisible();
    await expect(canvas.queryByText('mila@example.test')).toBeNull();
    await expect(canvas.getByText('No cashier roles are assigned to this point of sale.')).toBeVisible();
  },
};

export const AssociatesLoading: Story = {
  args: associates({ state: 'loading', associates: undefined }),
};

export const Transactions: Story = {
  args: transactions(),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'Bo Buyer' })).toBeVisible();
    await expect(canvas.getByText('Card terminal').closest('a')).toBeNull();
  },
};

export const TransactionsEmpty: Story = {
  args: transactions({ transactions: [], totalCount: 0 }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No transactions yet')).toBeVisible();
  },
};

export const TransactionsLoading: Story = {
  args: transactions({ state: 'loading', transactions: [], totalCount: 0 }),
};

const FULL_PAGE = transactions({
  transactions: Array.from({ length: 20 }, (_, index) => ({ ...TRANSACTIONS[1]!, id: index + 1 })),
  totalCount: 45,
});

async function expectRowsScrollInsideShell(canvas: ReturnType<typeof within>) {
  await expect(await canvas.findAllByRole('link', { name: 'Bo Buyer' })).toHaveLength(20);
  const doc = document.documentElement;
  await expect(doc.scrollHeight).toBe(doc.clientHeight);
  await expect(doc.scrollWidth).toBe(doc.clientWidth);
  const rows = canvas.getByTestId('pos-transactions').querySelector('.overflow-auto');
  await expect(rows).not.toBeNull();
  await expect(rows!.scrollHeight).toBeGreaterThan(rows!.clientHeight);
  const next = canvas.getByRole('button', { name: 'Next' }).getBoundingClientRect();
  await expect(next.bottom).toBeLessThanOrEqual(doc.clientHeight);
}

export const TransactionsShellFit: Story = {
  parameters: { layout: 'fullscreen', shellFrame: true },
  args: FULL_PAGE,
  play: ({ canvas }) => expectRowsScrollInsideShell(canvas),
};

export const TransactionsShellFitWithMaintenanceBanner: Story = {
  parameters: { layout: 'fullscreen', shellFrame: true, maintenanceActive: true },
  args: FULL_PAGE,
  play: ({ canvas }) => expectRowsScrollInsideShell(canvas),
};

export const TransactionsOnPhoneScrollThePage: Story = {
  globals: { viewport: { value: 'phone' } },
  parameters: { layout: 'fullscreen', shellFrame: true },
  args: FULL_PAGE,
  play: async ({ canvas }) => {
    await expect(await canvas.findAllByRole('link', { name: 'Bo Buyer' })).toHaveLength(20);
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBeLessThanOrEqual(doc.clientHeight);
    const main = canvas.getByRole('main');
    await expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
    const rows = canvas.getByTestId('pos-transactions').querySelector('.overflow-auto');
    await expect(rows).not.toBeNull();
    await expect(rows!.scrollHeight).toBe(rows!.clientHeight);
  },
};

export const TransactionOpened: Story = {
  args: openTransaction(),
  play: async () => {
    const dialog = await openedDialog();
    await expect(dialog.getByText('Pilsner')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Casper Cashier' })).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Board' })).toBeVisible();
  },
};

export const TransactionOpenedOnPhone: Story = {
  ...TransactionOpened,
  globals: { viewport: { value: 'phone' }, mode: 'dark' },
};

export const TransactionPaidByCard: Story = {
  args: openTransaction({
    transaction: {
      ...RECEIPT,
      from: POINT_OF_SALE.user,
      createdBy: POINT_OF_SALE.user,
      paidByTerminal: true,
    },
  }),
  play: async () => {
    const dialog = await openedDialog();
    await expect(dialog.getByText('Card terminal')).toBeVisible();
    await expect(dialog.queryByText('Entered by')).toBeNull();
  },
};

export const TransactionLoading: Story = {
  args: openTransaction({ state: 'loading', transaction: undefined }),
};

export const TransactionGone: Story = {
  args: openTransaction({ state: 'not-found', transaction: undefined }),
  play: async () => {
    const dialog = await openedDialog();
    await expect(dialog.getByRole('status')).toHaveTextContent(/no longer exists/);
  },
};

export const TransactionFailed: Story = {
  args: openTransaction({ state: 'error', transaction: undefined }),
  play: async () => {
    const dialog = await openedDialog();
    await userEvent.click(dialog.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledOnce();
  },
};

function LoadingToggle(args: PointOfSaleDetailContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <PointOfSaleDetailContent
        {...args}
        pointOfSale={loaded ? args.pointOfSale : undefined}
        state={loaded ? 'loaded' : 'loading'}
      />
    </>
  );
}

export const LoadingKeepsLoadedPosition: Story = {
  render: (args) => <LoadingToggle {...args} />,
  play: async ({ canvas }) => {
    const box = (name: RegExp) =>
      canvas.getByRole('heading', { name }).getBoundingClientRect();
    await canvas.findByTestId('pos-detail-skeleton');
    const before = [box(/^Containers/), box(/^Settings/)];
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await canvas.findByRole('heading', { name: 'Borrel Bar', level: 1 });
    const after = [box(/^Containers/), box(/^Settings/)];
    for (const [index, rect] of after.entries()) {
      await expect(Math.abs(rect.top - before[index]!.top)).toBeLessThanOrEqual(1);
      await expect(rect.left).toBeCloseTo(before[index]!.left, 0);
    }
  },
};
