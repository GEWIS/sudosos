import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TransactionResponse } from '@sudosos/api';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import { TransactionsTransfersShellStoryFrame, transactionsTransfersStoryI18n } from '../story-kit';
import { TransactionDetailContent, type TransactionDetailContentProps } from './TransactionDetailContent';
import {
  SAMPLE_AUDIT_ENTRIES,
  SAMPLE_HISTORY_NAMES,
  SAMPLE_INVOICE,
  SAMPLE_POS_REVISION,
  SAMPLE_TRANSACTION,
} from './story-fixtures';

const onDownloadPdf = fn();
const onRetry = fn();
const onRetryInvoices = fn();
const onRetryAudit = fn();
const onOpenCorrection = fn();
const onOpenDelete = fn();

const defaultArgs: TransactionDetailContentProps = {
  state: 'loaded',
  transaction: SAMPLE_TRANSACTION,
  breadcrumb: (
    <BackofficeBreadcrumb
      current="Transaction #101"
      fallback={{ label: 'Transactions & transfers', to: '/transactions-transfers' }}
    />
  ),
  trail: [],
  posRevisionState: 'loaded',
  posRevision: SAMPLE_POS_REVISION,
  invoicesState: 'loaded',
  invoices: [SAMPLE_INVOICE],
  auditState: 'loaded',
  auditEntries: SAMPLE_AUDIT_ENTRIES,
  historyNames: SAMPLE_HISTORY_NAMES,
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
    <>
      <button className="sr-only" data-testid="toggle-loaded" onClick={() => setLoaded(true)} type="button">
        Load data
      </button>
      <TransactionDetailContent
        {...props}
        state={loaded ? 'loaded' : 'loading'}
        transaction={loaded ? SAMPLE_TRANSACTION : undefined}
      />
    </>
  );
}

const LONG_TRANSACTION: TransactionResponse = {
  ...SAMPLE_TRANSACTION,
  subTransactions: SAMPLE_TRANSACTION.subTransactions.map((sub) => ({
    ...sub,
    subTransactionRows: Array.from({ length: 20 }, (_, index) => ({
      ...sub.subTransactionRows[0]!,
      id: sub.id * 100 + index,
      product: {
        ...sub.subTransactionRows[0]!.product,
        name: `${sub.container.name} product ${index + 1}`,
      },
    })),
  })),
};

const LONG_HISTORY = Array.from({ length: 12 }, (_, index) => ({
  ...SAMPLE_AUDIT_ENTRIES[0]!,
  id: index + 1,
}));

const LONG_ARGS: Partial<TransactionDetailContentProps> = {
  transaction: LONG_TRANSACTION,
  auditEntries: LONG_HISTORY,
};

const expectPageFitsWindow = async () => {
  const doc = document.documentElement;
  await expect(doc.scrollHeight).toBe(doc.clientHeight);
  await expect(doc.scrollWidth).toBe(doc.clientWidth);
};

const expectScrollsInside = async (element: HTMLElement) => {
  await expect(element.scrollHeight).toBeGreaterThan(element.clientHeight);
  await expect(element.scrollWidth).toBe(element.clientWidth);
  await expect(element.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    document.documentElement.clientHeight,
  );
};

const expectColumnsFitShell: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(await canvas.findByText('Snacks product 20')).toBeInTheDocument();
  await expectPageFitsWindow();
  await expectScrollsInside(canvas.getByTestId('transaction-products-column'));
  await expectScrollsInside(canvas.getByTestId('transaction-related-column'));
};

const meta: Meta<typeof TransactionDetailContent> = {
  title: 'Backoffice/TransactionsTransfers/TransactionDetail',
  component: TransactionDetailContent,
  decorators: [
    (Story, context) => (
      <TransactionsTransfersShellStoryFrame
        initialPath="/transactions-transfers/transactions/101"
        maintenanceActive={Boolean(context.parameters.maintenanceActive)}
      >
        <Story />
      </TransactionsTransfersShellStoryFrame>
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
    const history = canvas.getByTestId('entity-history-card');
    await expect(history).toHaveTextContent('€2.80 → €3.80');
    await expect(history).toHaveTextContent('Cola2 → 1');
    await expect(history).toHaveTextContent('Beer0 → 1');
    await expect(history).not.toHaveTextContent('Crisps');
    await userEvent.click(canvas.getByRole('button', { name: 'Correct' }));
    await expect(onOpenCorrection).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Delete' }));
    await expect(onOpenDelete).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Download PDF' }));
    await expect(onDownloadPdf).toHaveBeenCalledTimes(1);
  },
};

export const LoadedFitsWindow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Transaction #101' })).toBeVisible();
    await expectPageFitsWindow();
  },
};

export const LongPurchaseShellFit: Story = {
  args: LONG_ARGS,
  play: expectColumnsFitShell,
};

export const LongPurchaseShellFitWithBannerAndWarnings: Story = {
  parameters: { maintenanceActive: true },
  args: {
    ...LONG_ARGS,
    sellerPayoutWarnings: [
      { sellerId: 10, sellerName: 'BAC', payouts: [{ id: 1, reference: 'SP-1' }] },
      { sellerId: 11, sellerName: 'Cie', payouts: [{ id: 2, reference: 'SP-2' }] },
    ],
  },
  play: expectColumnsFitShell,
};

export const LongPurchaseWithoutRelatedDetails: Story = {
  args: {
    ...LONG_ARGS,
    canUpdate: false,
    canDelete: false,
    canListInvoices: false,
    canListAudit: false,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Snacks product 20')).toBeInTheDocument();
    await expectPageFitsWindow();
    await expect(canvas.queryByTestId('transaction-related-column')).toBeNull();
    const products = canvas.getByTestId('transaction-products-column');
    await expectScrollsInside(products);
    await expect(products.getBoundingClientRect().width).toBeCloseTo(
      canvas.getByTestId('transaction-summary-card').getBoundingClientRect().width,
      0,
    );
  },
};

export const LongPurchaseOnSmallLaptopScrollsUnderSummary: Story = {
  globals: { viewport: { value: 'smallLaptop' } },
  parameters: {
    viewport: {
      options: {
        smallLaptop: {
          name: 'Small laptop 1024 x 768',
          styles: { width: '1024px', height: '768px' },
          type: 'desktop',
        },
      },
    },
  },
  args: LONG_ARGS,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Snacks product 20')).toBeInTheDocument();
    await expect(document.documentElement.clientWidth).toBe(1024);
    await expectPageFitsWindow();
    await expectScrollsInside(canvas.getByTestId('transaction-detail-columns'));
    const products = canvas.getByTestId('transaction-products-column');
    await expect(products.scrollHeight).toBe(products.clientHeight);
  },
};

export const LongPurchaseOnPhoneScrollsThePage: Story = {
  globals: { viewport: { value: 'phone' } },
  args: LONG_ARGS,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Snacks product 20')).toBeInTheDocument();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBeLessThanOrEqual(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const main = canvas.getByRole('main');
    await expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
    const products = canvas.getByTestId('transaction-products-column');
    await expect(products.scrollHeight).toBe(products.clientHeight);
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
    await expect(canvas.queryByRole('button', { name: 'Correct' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Delete' })).toBeNull();
  },
};

export const TillRevisionLoading: Story = {
  args: { posRevisionState: 'loading', posRevision: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Correct' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Delete' })).toBeEnabled();
  },
};

export const TillDeleted: Story = {
  args: { posRevisionState: 'notFound', posRevision: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Correct' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Delete' })).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const frames = [
      'transaction-summary-card',
      'transaction-products-column',
      'transaction-related-column',
    ];
    const boxes = () => frames.map((id) => canvas.getByTestId(id).getBoundingClientRect());
    await canvas.findByTestId('transaction-detail-skeleton');
    const before = boxes();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getByRole('heading', { name: 'Transaction #101' })).toBeVisible();
    for (const [index, after] of boxes().entries()) {
      await expect(after.left).toBeCloseTo(before[index]!.left, 0);
      await expect(after.top).toBeCloseTo(before[index]!.top, 0);
      await expect(after.width).toBeCloseTo(before[index]!.width, 0);
      await expect(after.height).toBeCloseTo(before[index]!.height, 0);
    }
  },
};
