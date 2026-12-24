import type { VatGroupResponse } from '@sudosos/api';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { FinancialReportingStoryFrame } from '../story-kit';
import { VatGroupsTabContent, type VatGroupsTabContentProps } from './VatGroupsTabContent';

const GROUPS: VatGroupResponse[] = [
  { id: 1, name: 'High 21%', percentage: 21, hidden: false, deleted: false },
  { id: 2, name: 'Low 9%', percentage: 9, hidden: true, deleted: false },
  { id: 3, name: 'Zero', percentage: 0, hidden: false, deleted: false },
  { id: 4, name: 'Old 19%', percentage: 19, hidden: false, deleted: true },
];

const meta: Meta<typeof VatGroupsTabContent> = {
  title: 'Backoffice/FinancialReporting/VatGroups',
  component: VatGroupsTabContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <FinancialReportingStoryFrame>
        <div className="p-6">
          <Story />
        </div>
      </FinancialReportingStoryFrame>
    ),
  ],
  args: {
    state: 'loaded',
    groups: GROUPS,
    showDeleted: false,
    canCreate: true,
    canUpdate: true,
    onShowDeletedChange: fn(),
    onCreate: fn(),
    onEdit: fn(),
    onDelete: fn(),
    onRestore: fn(),
    onRetry: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof VatGroupsTabContent>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Edit High 21%' })).toBeVisible();
    await expect(canvas.queryByText('Old 19%')).toBeNull();
  },
};

export const WithDeleted: Story = {
  args: { showDeleted: true, restoreError: 'generic' },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Restore Old 19%' }));
    await expect(args.onRestore).toHaveBeenCalledWith(GROUPS[3]);
  },
};

export const Empty: Story = {
  args: { groups: [] },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No VAT groups')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', groups: [] },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

function Swap(props: VatGroupsTabContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <VatGroupsTabContent {...props} state={loaded ? 'loaded' : 'loading'} />
    </>
  );
}

export const Loading: Story = {
  render: (args) => <Swap {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const finish = await canvas.findByRole('button', { name: 'Finish loading' });
    const box = () => {
      const { x, y, width, height } = canvas.getByTestId('vat-groups-card').getBoundingClientRect();
      return { x, y, width, height };
    };
    const before = box();
    await userEvent.click(finish);
    await expect(await canvas.findByText('High 21%')).toBeVisible();
    await expect(box()).toEqual(before);
  },
};
