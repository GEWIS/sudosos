import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Badge } from './Badge';
import { Button } from './Button';
import { Card, CardContent, CardHeader, CardTitle } from './Card';
import { EmptyState } from './EmptyState';
import { PageHeader, SectionLabel } from './PageHeader';
import { Skeleton } from './Skeleton';

const meta: Meta = {
  title: 'Primitives/LayoutPrimitives',
};

export default meta;
type Story = StoryObj;

export const PageHeaderAndBadges: Story = {
  render: () => (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        actions={
          <>
            <Button variant="outline">Export</Button>
            <Button variant="primary">Top up</Button>
          </>
        }
        description="Manage your GEWIS wallet balance and recent transactions."
        eyebrow="Wallet"
        title="Balance and activity"
      />
      <Card>
        <CardHeader>
          <SectionLabel>Status pills</SectionLabel>
          <CardTitle>Semantic badges</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Badge variant="default">Default</Badge>
          <Badge variant="neutral">Neutral</Badge>
          <Badge variant="success">Completed</Badge>
          <Badge variant="warning">Pending</Badge>
          <Badge variant="destructive">Overdue</Badge>
          <Badge variant="outline">Draft</Badge>
        </CardContent>
      </Card>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Balance and activity' })).toBeVisible();
    await expect(canvas.getByText('Wallet')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Top up' })).toBeVisible();
  },
};

function EmptyStateDemo() {
  const [created, setCreated] = useState(false);
  return (
    <EmptyState
      action={
        <Button onClick={() => setCreated(true)} variant="primary">
          {created ? 'Created' : 'Create payment link'}
        </Button>
      }
      description="Payment links you generate will appear here for quick sharing."
      title="No payment links yet"
    />
  );
}

export const EmptyStateWithAction: Story = {
  render: () => <EmptyStateDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No payment links yet')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Create payment link' }));
    await expect(canvas.getByRole('button', { name: 'Created' })).toBeVisible();
  },
};

export const LoadingSkeleton: Story = {
  render: () => (
    <Card className="max-w-sm">
      <CardHeader className="gap-2">
        <Skeleton className="h-3 w-20" data-testid="skeleton-eyebrow" />
        <Skeleton className="h-10 w-36" />
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </CardContent>
    </Card>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('skeleton-eyebrow')).toHaveAttribute('aria-hidden', 'true');
  },
};
