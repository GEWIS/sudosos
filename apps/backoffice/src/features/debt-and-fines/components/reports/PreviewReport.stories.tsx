import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { PreviewReportContent, type PreviewReportContentProps } from './PreviewReportContent';
import { euros, FEE_FIGURES, FINE_FIGURES, StoryFrame } from './report-fixtures';

function StabilityHarness(props: PreviewReportContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded(true)}
        type="button"
      >
        Toggle loaded state
      </button>
      <div data-testid="preview">
        <PreviewReportContent
          {...props}
          preview={loaded ? { status: 'loaded', figures: FINE_FIGURES } : { status: 'loading' }}
        />
      </div>
    </>
  );
}

const meta: Meta<typeof PreviewReportContent> = {
  title: 'Backoffice/DebtAndFines/Reports/Preview',
  component: PreviewReportContent,
  decorators: [
    (Story) => (
      <StoryFrame>
        <div className="mx-auto max-w-lg bg-card p-8">
          <Story />
        </div>
      </StoryFrame>
    ),
  ],
  args: {
    kind: 'fines',
    draft: { from: null, until: '2025-04-01T00:00' },
    problem: null,
    lastEnd: '2025-02-28T23:00:00.000Z',
    openedAt: '2025-05-10T12:05:00.000Z',
    preview: { status: 'loaded', figures: FINE_FIGURES },
    canStore: true,
    storing: false,
    storeError: null,
    onDraftChange: fn(),
    onPreview: fn(),
    onStore: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Waived for 1 person')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Store report' }));
    await expect(await canvas.findByText('Enter a reference.')).toBeVisible();
    await expect(args.onStore).not.toHaveBeenCalled();
    await userEvent.type(canvas.getByLabelText('Reference'), ' March fines ');
    await userEvent.click(canvas.getByRole('button', { name: 'Store report' }));
    await expect(args.onStore).toHaveBeenCalledWith('March fines');
  },
};

export const AdministrativeCosts: Story = {
  args: { kind: 'administrativeCosts', preview: { status: 'loaded', figures: FEE_FIGURES } },
};

export const NegativeTotal: Story = {
  args: {
    preview: {
      status: 'loaded',
      figures: {
        ...FINE_FIGURES,
        totalInclVat: euros(-150),
        totalExclVat: euros(-124),
        vatAmount: euros(-26),
        fines: { handedOut: euros(100), waived: euros(250), waivedCount: 2 },
      },
    },
  },
};

export const Idle: Story = {
  args: { draft: { from: null, until: null }, preview: { status: 'idle' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText('From')).toHaveValue('01/03/2025 00:00');
    await expect(canvas.getByLabelText('Until')).toHaveValue('10/05/2025 14:05');
  },
};

export const FirstReport: Story = {
  args: {
    draft: { from: null, until: null },
    lastEnd: null,
    preview: { status: 'idle' },
    problem: 'incomplete',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Choose both dates.');
  },
};

export const Loading: Story = { args: { preview: { status: 'loading' } } };

export const Failed: Story = {
  args: { preview: { status: 'error', error: 'VAT_GROUP_NOT_CONFIGURED' } },
};

export const Overlap: Story = { args: { storeError: 'OVERLAPPING_REPORT' } };

export const ReadOnly: Story = { args: { canStore: false } };

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const box = () => {
      const { width, height } = canvas.getByTestId('preview').getBoundingClientRect();
      return [width, height].map(Math.round);
    };
    await expect(await canvas.findByTestId('preview')).toBeVisible();
    const before = box();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByText('Waived for 1 person')).toBeVisible();
    await expect(box()).toEqual(before);
  },
};
