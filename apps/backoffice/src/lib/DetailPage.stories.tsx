import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@sudosos/ui';
import { Check, Download, Trash2 } from 'lucide-react';
import { expect, fn, within } from 'storybook/test';
import { DetailColumns, DetailPage, DetailPageFailed, DetailPageUnavailable } from './DetailPage';

const onDelete = fn();
const breadcrumb = <nav aria-label="Breadcrumb">Records / Record 12</nav>;

function Section({ title }: { title: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>Details</CardContent>
    </Card>
  );
}

const meta: Meta = { title: 'Backoffice/DetailPage', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

export const WithRail: Story = {
  render: () => (
    <DetailPage
      actions={[
        { id: 'delete', label: 'Delete record', icon: Trash2, tone: 'destructive', onSelect: onDelete },
        { id: 'approve', label: 'Approve', icon: Check, tone: 'primary', onSelect: fn() },
        { id: 'pdf', label: 'Download PDF', icon: Download, tone: 'safe', onSelect: fn() },
      ]}
      badge={<Badge variant="success">Active</Badge>}
      breadcrumb={breadcrumb}
      title="Record 12"
    >
      <DetailColumns rail={<Section title="Summary" />} railLabel="Summary">
        <Section title="Contents" />
      </DetailColumns>
    </DetailPage>
  ),
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const buttons = canvas.getAllByRole('button');
    await expect(buttons.map((button) => button.textContent)).toEqual([
      'Download PDF',
      'Approve',
      'Delete record',
    ]);
    const title = canvas.getByRole('heading', { level: 1 }).getBoundingClientRect();
    const last = buttons[2]!.getBoundingClientRect();
    await expect(last.height).toBe(40);
    await expect(last.left).toBeGreaterThan(title.right);
    await userEvent.click(buttons[2]!);
    await expect(onDelete).toHaveBeenCalledOnce();
  },
};

export const BlockedAction: Story = {
  render: () => (
    <DetailPage
      actions={[
        {
          id: 'delete',
          label: 'Delete record',
          icon: Trash2,
          tone: 'destructive',
          onSelect: fn(),
          blockedReason: 'Settle the balance first.',
        },
      ]}
      breadcrumb={breadcrumb}
      title="A record with a title that is much longer than the space next to its actions"
    >
      <Section title="Contents" />
    </DetailPage>
  ),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Delete record' });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription('Settle the balance first.');
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

export const Unavailable: Story = {
  render: () => (
    <DetailPageUnavailable
      back={<a href="#records">Back to records</a>}
      breadcrumb={breadcrumb}
      description="It may have been deleted."
      title="Record not found"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { level: 1, name: 'Record not found' }),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  render: () => (
    <DetailPageFailed
      breadcrumb={breadcrumb}
      message="The record could not be loaded."
      onRetry={fn()}
      title="Record"
    />
  ),
};
