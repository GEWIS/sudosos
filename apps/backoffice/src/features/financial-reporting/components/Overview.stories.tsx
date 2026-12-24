import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { buildOverviewTable } from '../hooks/overview.pure';
import { parseFinancialReportingSearch } from '../hooks/search.pure';
import {
  FinancialReportingStoryFrame,
  OCTOBER_OVERVIEW,
  OCTOBER_WITH_STRIPE_PERIOD,
  summaryOf,
} from '../story-kit';
import { OverviewTabContent, type OverviewTabContentProps } from './OverviewTabContent';

const TODAY = '2026-12-24';
const OCTOBER = parseFinancialReportingSearch({ since: '2024-10-01', until: '2024-10-31' }, TODAY);

const meta: Meta<typeof OverviewTabContent> = {
  title: 'Backoffice/FinancialReporting/Overview',
  component: OverviewTabContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <FinancialReportingStoryFrame>
        <div className="flex flex-col gap-4 p-6">
          <Story />
        </div>
      </FinancialReportingStoryFrame>
    ),
  ],
  args: {
    state: 'loaded',
    table: buildOverviewTable(OCTOBER_OVERVIEW),
    isChecking: false,
    search: OCTOBER,
    sellerPayouts: { state: 'loaded', totals: [] },
    today: TODAY,
    trail: [{ label: 'Financial overview', to: '/financial-reporting' }],
    onPeriodChange: fn(),
    onToggleRow: fn(),
    onOpenStripePeriod: fn(),
    onRetry: fn(),
    onRetrySellerPayouts: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof OverviewTabContent>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('The categories explain the change')).toBeVisible();
    await expect(canvas.getByRole('table')).toHaveAccessibleName('Balance and transfers, October 2024');
  },
};

export const Expanded: Story = {
  args: {
    search: { ...OCTOBER, open: ['stripe', 'sellerPayouts', 'fines'] },
    sellerPayouts: {
      state: 'loaded',
      totals: [
        {
          organ: { id: 1, firstName: 'BAC', lastName: '' },
          amountCents: 19400,
          reversals: [{ payoutId: 1, amountCents: 9700, reversedAt: '2024-11-05T10:00:00.000Z' }],
        },
        { organ: { id: 2, firstName: 'Cie', lastName: '' }, amountCents: 400, reversals: [] },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'BAC' })).toBeVisible();
    await expect(canvas.getByText('€97.00 reversed on Nov 5, 2024')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Waived fines' })).toBeVisible();
  },
};

export const StripePeriod: Story = {
  args: {
    table: buildOverviewTable(OCTOBER_WITH_STRIPE_PERIOD),
    search: {
      ...OCTOBER,
      stripe: { fromDate: '2024-09-30T09:59:59.999Z', tillDate: '2024-10-22T10:00:01.000Z' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findAllByText('Balance in the bookkeeping')).toHaveLength(2);
    await expect(canvas.getByText('€90.50')).toBeVisible();
  },
};

export const Empty: Story = {
  args: {
    table: buildOverviewTable({
      openingCents: 0,
      closingCents: 0,
      summary: summaryOf({}),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Write-offs')).toBeVisible();
  },
};

export const DoesNotAddUp: Story = {
  args: { table: buildOverviewTable({ ...OCTOBER_OVERVIEW, closingCents: 11100 }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('The categories do not explain €0.50 of the change.'),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', table: undefined },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

function Swap(props: OverviewTabContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <OverviewTabContent
        {...props}
        isChecking={!loaded}
        state={loaded ? 'loaded' : 'loading'}
        table={loaded ? props.table : undefined}
      />
    </>
  );
}

export const Loading: Story = {
  render: (args) => <Swap {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const finish = await canvas.findByRole('button', { name: 'Finish loading' });
    const boxes = () =>
      ['overview-card', 'overview-row-stripe', 'overview-row-manual', 'overview-closing'].map(
        (testId) => {
          const { x, y, width, height } = canvas.getByTestId(testId).getBoundingClientRect();
          return { testId, x, y, width, height };
        },
      );
    const before = boxes();
    await userEvent.click(finish);
    await expect(await canvas.findByText('The categories explain the change')).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};
