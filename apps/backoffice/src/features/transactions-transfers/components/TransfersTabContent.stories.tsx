import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { parseTransactionsTransfersSearch } from '../hooks/searchParams.pure';
import { TransactionsTransfersStoryFrame, transactionsTransfersStoryI18n } from '../story-kit';
import { TransfersTabContent, type TransfersTabContentProps } from './TransfersTabContent';
import { EMPTY_SUMMARY, SAMPLE_SUMMARY, SAMPLE_TRANSFERS } from './story-fixtures';

const onSearchChange = fn();
const onClearFilters = fn();
const onRetry = fn();
const onRetrySummary = fn();
const onSelectTransfer = fn();

const defaultArgs: TransfersTabContentProps = {
  search: parseTransactionsTransfersSearch({ tab: 'transfers' }),
  state: 'loaded',
  transfers: SAMPLE_TRANSFERS,
  totalCount: SAMPLE_TRANSFERS.length,
  summaryState: 'loaded',
  summary: SAMPLE_SUMMARY,
  canListUsers: false,
  onSearchChange,
  onClearFilters,
  onRetry,
  onRetrySummary,
  onSelectTransfer,
};

function StabilityHarness(props: TransfersTabContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <button className="sr-only" data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load data
      </button>
      <TransfersTabContent
        {...props}
        state={loaded ? 'loaded' : 'loading'}
        summary={loaded ? SAMPLE_SUMMARY : undefined}
        summaryState={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? SAMPLE_TRANSFERS.length : 0}
        transfers={loaded ? SAMPLE_TRANSFERS : []}
      />
    </div>
  );
}

const meta: Meta<typeof TransfersTabContent> = {
  title: 'Backoffice/TransactionsTransfers/TransfersTab',
  component: TransfersTabContent,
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
    onRetrySummary.mockClear();
    onSelectTransfer.mockClear();
    await transactionsTransfersStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof TransfersTabContent>;

export const Loading: Story = {
  args: {
    state: 'loading',
    transfers: [],
    totalCount: 0,
    summaryState: 'loading',
    summary: undefined,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transfers-summary-loading')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByTestId('transfers-table-card')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByTestId('transfers-table-card-loading')).toBeVisible();
  },
};

export const Empty: Story = {
  args: {
    state: 'loaded',
    transfers: [],
    totalCount: 0,
    summaryState: 'loaded',
    summary: EMPTY_SUMMARY,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No transfers found')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', transfers: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load transfers.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const categoryFilter = canvas.getByTestId('transfers-category-filter');
    await expect(categoryFilter).toBeVisible();
    expect(categoryFilter.scrollWidth).toBeLessThanOrEqual(categoryFilter.clientWidth);
    expect(canvas.getByRole('button', { name: /Deposits/ }).textContent?.trim()).toBe('Deposits');
    await expect(canvas.getByTestId('transfers-summary-line')).toHaveTextContent('7 transfers');
    await expect(canvas.getByTestId('transfers-summary-line')).toHaveTextContent('€54.50');
    await expect(canvas.getByRole('link', { name: '#201' })).toBeVisible();
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Select transfer #201' }));
    await expect(canvas.getByTestId('transfers-summary-line')).toHaveTextContent('Selected volume');
    await expect(canvas.getByTestId('transfers-summary-line')).toHaveTextContent('€20.00');
    await userEvent.click(canvas.getByRole('button', { name: /Deposits/ }));
    await expect(onSearchChange).toHaveBeenCalledWith({ category: 'deposit', page: 1 });
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const before = canvas.getByTestId('transfers-table-card-loading').querySelector('table')!.getBoundingClientRect();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getByRole('link', { name: '#201' })).toBeVisible();
    const after = canvas.getByTestId('transfers-table-card').querySelector('table')!.getBoundingClientRect();
    await expect(after.left).toBeCloseTo(before.left, 0);
    await expect(after.width).toBeCloseTo(before.width, 0);
    await expect(after.height).toBeCloseTo(before.height, 0);
  },
};
