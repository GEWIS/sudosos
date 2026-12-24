import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { DebtStoryFrame, LoadedSwap, makeWriteOff } from '../components/debtors/test-kit';
import {
  WriteOffDetailContent,
  type WriteOffDetailContentProps,
} from '../components/write-offs/WriteOffDetailContent';

const READY: WriteOffDetailContentProps = {
  state: 'ready',
  writeOff: makeWriteOff(7, 'Cas', 4800),
  trail: [{ label: 'Write-offs', to: '/write-offs', search: { tab: 'history' } }],
  canOpenTransfer: true,
  pdfPending: false,
  pdfError: null,
  onDownloadPdf: fn(),
};
const onRetry = fn();

const meta: Meta = {
  title: 'Backoffice/DebtAndFines/WriteOffDetail',
  decorators: [
    (Story) => (
      <DebtStoryFrame>
        <Story />
      </DebtStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
};

export default meta;
type Story = StoryObj;

export const Ready: Story = {
  render: () => <WriteOffDetailContent {...READY} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'SDS-WR-0007' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: '#97' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Write-offs' })).toHaveAttribute(
      'href',
      '/write-offs?tab=history',
    );
  },
};

export const WithoutTransfer: Story = {
  render: () => (
    <WriteOffDetailContent
      {...READY}
      writeOff={{ ...makeWriteOff(7, 'Cas', 4800), transfer: undefined as never }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Cas Berg')).toBeVisible();
    await expect(canvas.getByText('Transfer').nextElementSibling).toHaveTextContent(/^-$/);
  },
};

export const PdfFailed: Story = {
  render: () => <WriteOffDetailContent {...READY} pdfError="PDF_SERVICE_FAILED" />,
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole('alert')).toBeVisible();
  },
};

export const Loading: Story = {
  render: () => <WriteOffDetailContent state="loading" />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Download PDF' }),
    ).toBeDisabled();
  },
};

export const Failed: Story = {
  render: () => <WriteOffDetailContent onRetry={onRetry} state="failed" />,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const NotFound: Story = {
  render: () => <WriteOffDetailContent state="notFound" />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('This write-off does not exist.'),
    ).toBeVisible();
  },
};

export const NoAccess: Story = {
  render: () => <WriteOffDetailContent state="noAccess" />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Your account has no permission to see write-offs.'),
    ).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: () => (
    <LoadedSwap>
      {(loaded) => <WriteOffDetailContent {...(loaded ? READY : { state: 'loading' })} />}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('write-off-detail-loading');
    const boxes = () =>
      [
        canvas.getByTestId('write-off-card'),
        canvas.getByRole('button', { name: 'Download PDF' }),
      ].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByText('Cas Berg')).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};
