import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import { TransactionsTransfersStoryFrame, transactionsTransfersStoryI18n } from '../story-kit';
import { TransferDetailContent, type TransferDetailContentProps } from './TransferDetailContent';
import { SAMPLE_TRANSFERS } from './story-fixtures';

const onDownloadPdf = fn();
const onRetry = fn();
const onRetryAudit = fn();
const onOpenDelete = fn();

const defaultArgs: TransferDetailContentProps = {
  state: 'loaded',
  transfer: SAMPLE_TRANSFERS[0],
  breadcrumb: (
    <BackofficeBreadcrumb
      current="Transfer #201"
      fallback={{ label: 'Transactions & transfers', to: '/transactions-transfers' }}
    />
  ),
  trail: [],
  auditState: 'loaded',
  auditEntries: [],
  historyNames: { users: new Map(), products: new Map(), pointsOfSale: new Map() },
  canListAudit: true,
  canDelete: true,
  canDownloadPdf: true,
  pdfPending: false,
  pdfFailed: false,
  onDownloadPdf,
  onRetry,
  onRetryAudit,
  onOpenDelete,
};

function StabilityHarness(props: TransferDetailContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div data-testid="detail-frame">
      <button className="sr-only" data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load data
      </button>
      <TransferDetailContent
        {...props}
        state={loaded ? 'loaded' : 'loading'}
        transfer={loaded ? SAMPLE_TRANSFERS[0] : undefined}
      />
    </div>
  );
}

const meta: Meta<typeof TransferDetailContent> = {
  title: 'Backoffice/TransactionsTransfers/TransferDetail',
  component: TransferDetailContent,
  decorators: [
    (Story) => (
      <TransactionsTransfersStoryFrame initialPath="/transactions-transfers/transfers/201">
        <Story />
      </TransactionsTransfersStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onDownloadPdf.mockClear();
    onRetry.mockClear();
    onRetryAudit.mockClear();
    onOpenDelete.mockClear();
    await transactionsTransfersStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof TransferDetailContent>;

export const Loading: Story = {
  args: { state: 'loading', transfer: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transfer-detail-skeleton')).toHaveAttribute('aria-busy', 'true');
  },
};

export const EmptyNotFound: Story = {
  args: { state: 'notFound', transfer: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Not found or not permitted', level: 1 })).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'failed', transfer: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const LoadedDeposit: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Transfer #201' })).toBeVisible();
    await expect(canvas.getByTestId('transfer-source-card')).toHaveTextContent('Deposit');
    await userEvent.click(canvas.getByRole('button', { name: 'Download PDF' }));
    await expect(onDownloadPdf).toHaveBeenCalledTimes(1);
    await expect(canvas.queryByRole('button', { name: 'Delete transfer' })).toBeNull();
  },
};

export const LoadedManual: Story = {
  args: { transfer: SAMPLE_TRANSFERS[4] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Between accounts')).toBeVisible();
    const deleteButton = canvas.getByRole('button', { name: 'Delete transfer' });
    const pdfButton = canvas.getByRole('button', { name: 'Download PDF' });
    const deleteBox = deleteButton.getBoundingClientRect();
    const pdfBox = pdfButton.getBoundingClientRect();
    expect(Math.abs(deleteBox.y - pdfBox.y)).toBeLessThanOrEqual(1);
    expect(pdfBox.right).toBeLessThanOrEqual(deleteBox.left);
    await userEvent.click(deleteButton);
    await expect(onOpenDelete).toHaveBeenCalledTimes(1);
  },
};

export const LoadedReversed: Story = {
  args: { transfer: { ...SAMPLE_TRANSFERS[4]!, reversedById: 209 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transfer-source-card')).toHaveTextContent('Reversed by transfer');
    await expect(canvas.getByRole('link', { name: '#209' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Download PDF' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Delete transfer' })).toBeNull();
  },
};

export const LoadedReversal: Story = {
  args: { transfer: { ...SAMPLE_TRANSFERS[7]!, reversesId: 207 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Reversal debits')).toBeVisible();
    await expect(canvas.getByTestId('transfer-source-card')).toHaveTextContent('Reverses transfer');
    await expect(canvas.getByRole('link', { name: '#207' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Delete transfer' })).toBeNull();
  },
};

export const LoadedFine: Story = {
  args: { transfer: SAMPLE_TRANSFERS[1] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transfer-source-card')).toHaveTextContent('Handout date');
    await userEvent.click(canvas.getByRole('button', { name: 'Download PDF' }));
    await expect(onDownloadPdf).toHaveBeenCalledTimes(1);
    await expect(canvas.queryByRole('button', { name: 'Delete transfer' })).toBeNull();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const before = canvas.getByTestId('detail-frame').getBoundingClientRect();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getByRole('heading', { name: 'Transfer #201' })).toBeVisible();
    const after = canvas.getByTestId('detail-frame').getBoundingClientRect();
    await expect(after.left).toBeCloseTo(before.left, 0);
    await expect(after.width).toBeCloseTo(before.width, 0);
  },
};
