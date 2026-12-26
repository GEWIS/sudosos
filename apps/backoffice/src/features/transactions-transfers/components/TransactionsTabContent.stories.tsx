import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { parseTransactionsTransfersSearch } from '../hooks/searchParams.pure';
import { TransactionsTransfersStoryFrame, transactionsTransfersStoryI18n } from '../story-kit';
import { TransactionsTabContent, type TransactionsTabContentProps } from './TransactionsTabContent';
import { SAMPLE_TRANSACTIONS } from './story-fixtures';

const onSearchChange = fn();
const onClearFilters = fn();
const onRetry = fn();
const onSelectTransaction = fn();

const defaultArgs: TransactionsTabContentProps = {
  search: parseTransactionsTransfersSearch({ tab: 'transactions' }),
  state: 'loaded',
  transactions: SAMPLE_TRANSACTIONS,
  totalCount: SAMPLE_TRANSACTIONS.length,
  canListUsers: false,
  canListPos: false,
  canListProducts: false,
  organMode: false,
  organs: [],
  posOptions: [],
  productOptions: [],
  onSearchChange,
  onClearFilters,
  onRetry,
  onSelectTransaction,
};

function StabilityHarness(props: TransactionsTabContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <button className="sr-only" data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load data
      </button>
      <TransactionsTabContent
        {...props}
        state={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? SAMPLE_TRANSACTIONS.length : 0}
        transactions={loaded ? SAMPLE_TRANSACTIONS : []}
      />
    </div>
  );
}

const meta: Meta<typeof TransactionsTabContent> = {
  title: 'Backoffice/TransactionsTransfers/TransactionsTab',
  component: TransactionsTabContent,
  decorators: [
    (Story) => (
      <TransactionsTransfersStoryFrame>
        <Story />
      </TransactionsTransfersStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onSearchChange.mockClear();
    onClearFilters.mockClear();
    onRetry.mockClear();
    onSelectTransaction.mockClear();
    await transactionsTransfersStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof TransactionsTabContent>;

export const Loading: Story = {
  args: { state: 'loading', transactions: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transactions-table-card')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByTestId('transactions-table-card-loading')).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Buyer' })).toBeVisible();
  },
};

export const Empty: Story = {
  args: { state: 'loaded', transactions: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No transactions found')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', transactions: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load transactions.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: '#101' })).toBeVisible();
    await expect(canvas.getAllByText('Anna Alpha')[0]).toBeVisible();
    await expect(canvas.getAllByText('Eva Enter')[0]).toBeVisible();
    await expect(canvas.getByText('Card')).toBeVisible();
    await userEvent.click(canvas.getByRole('link', { name: '#101' }));
  },
};

export const ShareMode: Story = {
  args: {
    search: parseTransactionsTransfersSearch({ tab: 'transactions', seller: '11' }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('columnheader', { name: 'Share' })).toBeVisible();
    await expect(canvas.getByTestId('transactions-share-note')).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const before = canvas.getByTestId('transactions-table-card-loading').querySelector('table')!.getBoundingClientRect();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getByRole('link', { name: '#101' })).toBeVisible();
    const after = canvas.getByTestId('transactions-table-card').querySelector('table')!.getBoundingClientRect();
    await expect(after.left).toBeCloseTo(before.left, 0);
    await expect(after.width).toBeCloseTo(before.width, 0);
    await expect(after.height).toBeCloseTo(before.height, 0);
  },
};
