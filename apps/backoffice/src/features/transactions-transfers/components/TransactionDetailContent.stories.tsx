import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { TransactionsTransfersStoryFrame, transactionsTransfersStoryI18n } from '../story-kit';
import { TransactionDetailContent, type TransactionDetailContentProps } from './TransactionDetailContent';
import { SAMPLE_AUDIT_ENTRIES, SAMPLE_INVOICE, SAMPLE_POS_REVISION, SAMPLE_TRANSACTION } from './story-fixtures';

const onDownloadPdf = fn();
const onRetry = fn();
const onRetryInvoices = fn();
const onRetryAudit = fn();
const onOpenCorrection = fn();
const onOpenDelete = fn();

const defaultArgs: TransactionDetailContentProps = {
  state: 'loaded',
  transaction: SAMPLE_TRANSACTION,
  posRevisionState: 'loaded',
  posRevision: SAMPLE_POS_REVISION,
  invoicesState: 'loaded',
  invoices: [SAMPLE_INVOICE],
  auditState: 'loaded',
  auditEntries: SAMPLE_AUDIT_ENTRIES,
  canOpenUsers: true,
  canListInvoices: true,
  canListAudit: true,
  canUpdate: true,
  canDelete: true,
  canDownloadPdf: true,
  pdfPending: false,
  pdfFailed: false,
  sellerPayoutWarnings: [],
  onDownloadPdf,
  onRetry,
  onRetryInvoices,
  onRetryAudit,
  onOpenCorrection,
  onOpenDelete,
};

function StabilityHarness(props: TransactionDetailContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div data-testid="detail-frame">
      <button className="sr-only" data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load data
      </button>
      <TransactionDetailContent
        {...props}
        state={loaded ? 'loaded' : 'loading'}
        transaction={loaded ? SAMPLE_TRANSACTION : undefined}
      />
    </div>
  );
}

const meta: Meta<typeof TransactionDetailContent> = {
  title: 'Backoffice/TransactionsTransfers/TransactionDetail',
  component: TransactionDetailContent,
  decorators: [
    (Story) => (
      <TransactionsTransfersStoryFrame initialPath="/transactions-transfers/transactions/101">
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
    onRetryInvoices.mockClear();
    onRetryAudit.mockClear();
    onOpenCorrection.mockClear();
    onOpenDelete.mockClear();
    await transactionsTransfersStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof TransactionDetailContent>;

export const Loading: Story = {
  args: { state: 'loading', transaction: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transaction-detail-skeleton')).toHaveAttribute('aria-busy', 'true');
  },
};

export const EmptyNotFound: Story = {
  args: { state: 'notFound', transaction: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Not found or not permitted', level: 1 })).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'failed', transaction: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Transaction #101' })).toBeVisible();
    await expect(canvas.getByTestId('seller-card-30')).toHaveTextContent('Cola');
    await expect(canvas.getByTestId('seller-card-31')).toHaveTextContent('Crisps');
    await expect(canvas.getAllByRole('link', { name: 'Invoice #7' })[0]).toBeVisible();
    await expect(canvas.getByText('Treasurer Admin')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Correct' }));
    await expect(onOpenCorrection).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Delete' }));
    await expect(onOpenDelete).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Download PDF' }));
    await expect(onDownloadPdf).toHaveBeenCalledTimes(1);
  },
};

export const CardLocked: Story = {
  args: {
    transaction: {
      ...SAMPLE_TRANSACTION,
      paidByTerminal: true,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('transaction-actions-card')).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Correct' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Delete' })).toBeNull();
  },
};

export const TillDeleted: Story = {
  args: { posRevisionState: 'notFound', posRevision: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('transaction-actions-card')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Correct' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Delete' })).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const before = canvas.getByTestId('detail-frame').getBoundingClientRect();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getByRole('heading', { name: 'Transaction #101' })).toBeVisible();
    const after = canvas.getByTestId('detail-frame').getBoundingClientRect();
    await expect(after.left).toBeCloseTo(before.left, 0);
    await expect(after.width).toBeCloseTo(before.width, 0);
  },
};
