import { Button } from '@sudosos/ui';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { parseDebtSearch } from '../../hooks/search.pure';
import { FEE_REPORT, FINE_REPORT, StoryFrame } from './report-fixtures';
import { ReportsCard, type ReportsCardProps } from './ReportsCard';

const REPORTS = [
  {
    ...FINE_REPORT,
    id: 13,
    reference: 'A long reference for the fines of the whole first quarter',
  },
  { ...FINE_REPORT, cancelledAt: '2025-05-03T10:00:00.000Z' },
  { ...FINE_REPORT, id: 11 },
];

const onRetry = fn();
const onSearchChange = fn();

function StabilityHarness(props: ReportsCardProps) {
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
      <ReportsCard
        {...props}
        reports={loaded ? REPORTS : []}
        state={loaded ? 'loaded' : 'loading'}
      />
    </>
  );
}

const meta: Meta<typeof ReportsCard> = {
  title: 'Backoffice/DebtAndFines/Reports/List',
  component: ReportsCard,
  decorators: [
    (Story) => (
      <StoryFrame>
        <div className="mx-auto flex max-w-[90rem] flex-col gap-4 p-6 lg:h-dvh lg:min-h-[45rem]">
          <Story />
        </div>
      </StoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    kind: 'fines',
    search: parseDebtSearch({ tab: 'reports' }),
    reports: REPORTS,
    trail: [{ label: 'Debt & fines', to: '/debt-and-fines' }],
    actions: <Button variant="outline">Make report</Button>,
    onSearchChange,
    onRetry,
    onOpenReport: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'SDS-FR-0012' })).toBeVisible();
    await expect(canvas.getByText('Cancelled')).toBeVisible();
    await expect(canvas.getByText('3 reports')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Reference' }));
    await expect(onSearchChange).toHaveBeenCalledWith({ sort: 'reference' });
  },
};

export const AdministrativeCosts: Story = {
  args: {
    kind: 'administrativeCosts',
    reports: [FEE_REPORT],
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('link', { name: 'SDS-IC-0007' }),
    ).toBeVisible();
  },
};

export const Loading: Story = {
  args: { state: 'loading', reports: [] },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByTestId('debt-reports-loading')).toBeVisible();
  },
};

export const Empty: Story = {
  args: { reports: [] },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('No fine reports stored yet.'),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', reports: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilityHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('debt-reports-loading')).toBeVisible();
    const boxes = () =>
      [canvas.getByTestId('debt-reports'), canvas.getAllByRole('row')[1]!].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'SDS-FR-0013' })).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};
