import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  PaymentRequestsDirectoryContent,
  type PaymentRequestsDirectoryContentProps,
} from '../components/PaymentRequestsDirectoryContent';
import { parsePaymentRequestsSearch } from '../hooks/payment-requests.pure';
import { RoutedStory, sample } from '../story-kit';

const REQUESTS = [
  sample(1),
  sample(2, { status: 'PAID' }),
  sample(3, { status: 'EXPIRED' }),
  sample(4, { status: 'CANCELLED' }),
];

const meta: Meta<typeof PaymentRequestsDirectoryContent> = {
  title: 'Backoffice/PaymentRequests/Directory',
  component: PaymentRequestsDirectoryContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <RoutedStory>
        <div className="flex min-h-[50rem] flex-col p-6">
          <Story />
        </div>
      </RoutedStory>
    ),
  ],
  args: {
    state: 'loaded',
    requests: REQUESTS,
    totalCount: REQUESTS.length,
    search: parsePaymentRequestsSearch({}),
    canCreate: true,
    trail: [{ label: 'Payment requests', to: '/payment-requests' }],
    onSearchChange: fn(),
    onClearFilters: fn(),
    onRetry: fn(),
    onCreate: fn(),
    onSelect: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof PaymentRequestsDirectoryContent>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Anna Member 1' })).toBeVisible();
  },
};

export const Empty: Story = {
  args: { requests: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No payment requests yet.')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', requests: [], totalCount: 0 },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const NotEnabled: Story = {
  args: { state: 'notEnabled', requests: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Payment links are not enabled on this server'),
    ).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'New payment request' })).toBeNull();
  },
};

function Swap(props: PaymentRequestsDirectoryContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <PaymentRequestsDirectoryContent {...props} state={loaded ? 'loaded' : 'loading'} />
    </div>
  );
}

export const Loading: Story = {
  render: (args) => <Swap {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const finish = await canvas.findByRole('button', { name: 'Finish loading' });
    const box = () => {
      const { x, y, width, height } = canvas
        .getByTestId('payment-requests-card')
        .getBoundingClientRect();
      return { x, y, width, height };
    };
    const rowHeight = () =>
      canvasElement.querySelector('tbody tr')!.getBoundingClientRect().height;
    const before = box();
    const skeletonRow = rowHeight();
    await userEvent.click(finish);
    await expect(await canvas.findByRole('link', { name: 'Anna Member 1' })).toBeVisible();
    await expect(box()).toEqual(before);
    await expect(rowHeight()).toBe(skeletonRow);
  },
};
