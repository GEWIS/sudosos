import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  PaymentRequestDetailContent,
  type PaymentRequestDetailReadyProps,
} from '../components/PaymentRequestDetailContent';
import { RoutedStory, sample } from '../story-kit';

const READY: PaymentRequestDetailReadyProps = {
  state: 'ready',
  request: sample(1, { description: 'Debt payoff' }),
  canUpdate: true,
  accountState: 'unavailable',
  onAction: fn(),
  onRetryAccount: fn(),
};

const meta: Meta<typeof PaymentRequestDetailContent> = {
  title: 'Backoffice/PaymentRequests/Detail',
  component: PaymentRequestDetailContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <RoutedStory>
        <div className="p-6">
          <Story />
        </div>
      </RoutedStory>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof PaymentRequestDetailContent>;

export const Pending: Story = {
  args: READY,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Mark paid' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Cancel request' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Copy payment link' })).toBeVisible();
    await expect(canvas.queryByText('Actions')).toBeNull();
  },
};

export const AccountLoading: Story = {
  args: { ...READY, accountState: 'loading' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Mark paid' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Cancel request' })).toBeEnabled();
  },
};

export const MarkedPaid: Story = {
  args: {
    ...READY,
    request: sample(1, {
      status: 'PAID',
      paidAt: '2026-03-12T10:00:00.000Z',
      fulfilledBy: { id: 2, firstName: 'Ada', lastName: 'Treasurer' },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Marked paid by Ada Treasurer')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Mark paid' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  },
};

export const NotFound: Story = {
  args: { state: 'notFound' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Payment request not found')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'failed', onRetry: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Try again' })).toBeVisible();
  },
};

export const NotEnabled: Story = {
  args: { state: 'notEnabled' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Payment links are not enabled on this server'),
    ).toBeVisible();
  },
};

export const RefreshFailed: Story = {
  args: { ...READY, refreshFailed: true, onRetryRefresh: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Could not refresh this payment request.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible();
  },
};

function Swap() {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <PaymentRequestDetailContent {...(loaded ? READY : { state: 'loading' as const })} />
    </>
  );
}

export const Loading: Story = {
  render: () => <Swap />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const finish = await canvas.findByRole('button', { name: 'Finish loading' });
    const box = () => {
      const { x, y, width, height } = canvas
        .getByTestId('payment-request-card')
        .getBoundingClientRect();
      return { x, y, width, height };
    };
    const before = box();
    await userEvent.click(finish);
    await expect(await canvas.findByRole('button', { name: 'Mark paid' })).toBeVisible();
    await expect(box()).toEqual(before);
  },
};
