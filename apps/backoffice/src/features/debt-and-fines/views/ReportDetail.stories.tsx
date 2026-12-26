import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import {
  ReportDetailContent,
  type ReportDetailContentProps,
  type ReportPageProps,
} from '../components/reports/ReportDetailContent';
import { FEE_REPORT, FINE_REPORT, StoryFrame } from '../components/reports/report-fixtures';

const onRetry = fn();
const onUpdateReference = fn(async () => null);

const READY: { state: 'report' } & ReportPageProps = {
  state: 'report',
  kind: 'fines',
  reportId: 12,
  report: FINE_REPORT,
  versions: { status: 'loaded', versions: [{ id: 31, createdAt: '2025-04-02T08:15:00.000Z' }] },
  canUpdate: true,
  canCancel: true,
  pdf: { download: fn(async () => undefined), pending: false, error: null },
  onRetryVersions: onRetry,
  onUpdateReference,
  onCancel: fn(async () => null),
};

const LOADING: ReportDetailContentProps = {
  ...READY,
  report: undefined,
  versions: { status: 'loading' },
};

function DetailStory({ props }: { props: ReportDetailContentProps }) {
  return <ReportDetailContent {...props} />;
}

function StabilityHarness() {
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
      <ReportDetailContent {...(loaded ? READY : LOADING)} />
    </>
  );
}

const meta: Meta<typeof DetailStory> = {
  title: 'Backoffice/DebtAndFines/Reports/Detail',
  component: DetailStory,
  decorators: [
    (Story) => (
      <StoryFrame>
        <div className="mx-auto max-w-5xl p-6">
          <Story />
        </div>
      </StoryFrame>
    ),
  ],
  globals: { viewport: { value: 'desktop' } },
  args: { props: READY },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Edit reference' }));
    const input = await screen.findByLabelText('Reference');
    await expect(input).toHaveValue('March fines');
    await userEvent.clear(input);
    await userEvent.type(input, 'Fines of March');
    await userEvent.click(screen.getByRole('button', { name: 'Save reference' }));
    await expect(onUpdateReference).toHaveBeenCalledWith('Fines of March');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  },
};

export const AdministrativeCosts: Story = {
  args: { props: { ...READY, kind: 'administrativeCosts', reportId: 7, report: FEE_REPORT } },
};

export const CancelConfirmation: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Cancel report' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Cancel SDS-FR-0012?' });
    await waitFor(() => expect(dialog).toBeVisible());
  },
};

export const Cancelled: Story = {
  args: {
    props: {
      ...READY,
      report: { ...FINE_REPORT, cancelledAt: '2025-05-03T10:00:00.000Z' },
      versions: {
        status: 'loaded',
        versions: [
          { id: 31, createdAt: '2025-04-02T08:15:00.000Z' },
          { id: 32, createdAt: '2025-04-03T09:00:00.000Z' },
          { id: 33, createdAt: '2025-05-03T10:00:00.000Z' },
        ],
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Cancelled on May 3, 2025')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Edit reference' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Cancel report' })).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Download PDF' })).toBeVisible();
  },
};

export const Loading: Story = { args: { props: LOADING } };

export const VersionsEmpty: Story = {
  args: { props: { ...READY, versions: { status: 'loaded', versions: [] } } },
};

export const VersionsFailed: Story = {
  args: { props: { ...READY, versions: { status: 'error' } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const NotFound: Story = { args: { props: { state: 'notFound', kind: 'fines' } } };

export const NoAccess: Story = { args: { props: { state: 'noAccess', kind: 'fines' } } };

export const Failed: Story = {
  args: { props: { state: 'failed', kind: 'fines', onRetry } },
};

export const LoadingToLoadedStability: Story = {
  render: () => <StabilityHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('report-detail-loading')).toBeVisible();
    const boxes = () =>
      ['report-details', 'report-figures-card', 'report-pdf-versions'].map(
        (testId) => {
          const { left, top, width, height } = canvas.getByTestId(testId).getBoundingClientRect();
          return [left, top, width, height].map(Math.round);
        },
      );
    const before = boxes();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByTestId('report-detail')).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};
