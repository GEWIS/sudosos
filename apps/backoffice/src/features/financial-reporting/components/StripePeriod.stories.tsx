import type { TransferWindow } from '@sudosos/api';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Dialog, DialogContent } from '@sudosos/ui';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test';
import { FinancialReportingStoryFrame, stripePayment } from '../story-kit';
import { StripePeriodContent, type StripePeriodContentProps } from './StripePeriodContent';

const PERIOD: TransferWindow = {
  fromDate: '2024-09-30T22:00:00.001Z',
  tillDate: '2024-10-31T23:00:00.001Z',
};
const START = [
  stripePayment(1, 'Anna', 5000, '2024-09-28T10:00:00.000Z'),
  stripePayment(2, 'Bram', 1500, '2024-09-30T10:00:00.000Z'),
  stripePayment(3, 'Anna', 3000, '2024-10-10T10:00:00.000Z'),
];
const END = [
  stripePayment(5, 'Carla', 4275, '2024-10-20T10:00:00.000Z'),
  stripePayment(6, 'Dirk', 1225, '2024-10-22T10:00:00.000Z'),
  stripePayment(7, 'Eva', 2000, '2024-10-31T10:00:00.000Z'),
];
const edge = { state: 'loaded', isExtending: false, onRetry: fn(), onShowMore: fn() } as const;

function Interactive(props: StripePeriodContentProps) {
  const [value, setValue] = useState(props.value);
  return (
    <Dialog open>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-3xl overflow-y-auto" closeLabel="Close">
        <StripePeriodContent {...props} onChange={setValue} value={value} />
      </DialogContent>
    </Dialog>
  );
}

const meta: Meta<typeof StripePeriodContent> = {
  title: 'Backoffice/FinancialReporting/StripePeriod',
  component: StripePeriodContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <FinancialReportingStoryFrame>
        <Story />
      </FinancialReportingStoryFrame>
    ),
  ],
  render: (args) => <Interactive {...args} />,
  args: {
    period: PERIOD,
    value: PERIOD,
    start: { ...edge, payments: START },
    end: { ...edge, payments: END },
    totals: {
      state: 'loaded',
      data: {
        count: 5,
        amountCents: 10600,
        byCategory: { deposit: 4500, terminalPayment: 600, paymentRequest: 5500 },
      },
    },
    onChange: fn(),
    onRetryTotals: fn(),
    onApply: fn(),
    onReset: fn(),
    onCancel: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof StripePeriodContent>;

async function seen(text: string) {
  await waitFor(() => expect(screen.getByText(text)).toBeVisible());
}

export const Loaded: Story = {
  play: async () => {
    await seen('€106.00');
    const bram = screen.getByRole('radio', { name: /^Bram Test, €15\.00/ });
    await expect(bram).not.toBeChecked();
    await userEvent.click(bram);
    await expect(bram).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /^Dirk Test, €12\.25/ }));
    await expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  },
};

export const LastBeforeFirst: Story = {
  args: {
    start: { ...edge, payments: [...START, ...END] },
    end: { ...edge, payments: [...START, ...END] },
  },
  play: async () => {
    await seen('€106.00');
    const [firstEva] = screen.getAllByRole('radio', { name: /^Eva Test/ });
    await userEvent.click(firstEva!);
    await userEvent.click(screen.getAllByRole('radio', { name: /^Bram Test/ })[1]!);
    await seen('The last payment is before the first.');
    await expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  },
};

export const Empty: Story = {
  args: { start: { ...edge, payments: [] }, end: { ...edge, payments: [] } },
  play: async () => {
    await seen('No Stripe payments around Oct 1, 2024');
  },
};

export const Failed: Story = {
  args: {
    start: { ...edge, state: 'error', payments: [] },
    end: { ...edge, state: 'error', payments: [] },
    totals: { state: 'error' },
  },
  play: async ({ args }) => {
    const [retry, , retryTotals] = await screen.findAllByRole('button', { name: 'Try again' });
    await userEvent.click(retry!);
    await expect(args.start.onRetry).toHaveBeenCalled();
    await expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    await userEvent.click(retryTotals!);
    await expect(args.onRetryTotals).toHaveBeenCalled();
  },
};

function Swap(props: StripePeriodContentProps) {
  const [loaded, setLoaded] = useState(false);
  const state = loaded ? 'loaded' : 'loading';
  return (
    <Dialog open>
      <DialogContent className="max-w-3xl" closeLabel="Close">
        <button className="sr-only" onClick={() => setLoaded(true)} type="button">
          Finish loading
        </button>
        <StripePeriodContent
          {...props}
          end={{ ...props.end, state }}
          start={{ ...props.start, state }}
          totals={loaded ? props.totals : { state }}
        />
      </DialogContent>
    </Dialog>
  );
}

export const Loading: Story = {
  render: (args) => <Swap {...args} />,
  play: async () => {
    const finish = await screen.findByRole('button', { name: 'Finish loading' });
    const height = () => screen.getByRole('dialog').offsetHeight;
    const before = height();
    await userEvent.click(finish);
    await seen('€106.00');
    await expect(height()).toBe(before);
  },
};
