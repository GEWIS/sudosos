import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './Tabs';

const meta: Meta<typeof Tabs> = {
  title: 'Primitives/Tabs',
  component: Tabs,
};

export default meta;
type Story = StoryObj<typeof Tabs>;

export const Segmented: Story = {
  render: () => (
    <Tabs className="max-w-md" defaultValue="activity" variant="segmented">
      <TabsList aria-label="Wallet sections">
        <TabsTrigger value="activity">Activity</TabsTrigger>
        <TabsTrigger value="topups">Top-ups</TabsTrigger>
        <TabsTrigger value="invoices">Invoices</TabsTrigger>
      </TabsList>
      <TabsContent value="activity">Recent bar and canteen purchases.</TabsContent>
      <TabsContent value="topups">Completed Stripe and iDEAL deposits.</TabsContent>
      <TabsContent value="invoices">Monthly member invoices.</TabsContent>
    </Tabs>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const activityTab = canvas.getByRole('tab', { name: 'Activity' });
    const topupsTab = canvas.getByRole('tab', { name: 'Top-ups' });
    const invoicesTab = canvas.getByRole('tab', { name: 'Invoices' });

    await expect(activityTab).toHaveAttribute('aria-selected', 'true');
    await expect(canvas.getByText('Recent bar and canteen purchases.')).toBeVisible();

    await userEvent.click(topupsTab);
    await expect(topupsTab).toHaveAttribute('aria-selected', 'true');
    await expect(canvas.getByText('Completed Stripe and iDEAL deposits.')).toBeVisible();

    await userEvent.keyboard('{ArrowRight}');
    await expect(invoicesTab).toHaveFocus();
    await expect(invoicesTab).toHaveAttribute('aria-selected', 'true');
    await expect(canvas.getByText('Monthly member invoices.')).toBeVisible();
  },
};

export const Underline: Story = {
  render: () => (
    <Tabs className="max-w-md" defaultValue="overview" variant="underline">
      <TabsList aria-label="Account details">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="ledger">Ledger</TabsTrigger>
        <TabsTrigger value="permissions">Permissions</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">Member account summary.</TabsContent>
      <TabsContent value="ledger">Financial history.</TabsContent>
      <TabsContent value="permissions">Assigned RBAC roles and scopes.</TabsContent>
    </Tabs>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const indicator = canvas.getByTestId('tabs-indicator');
    const ledgerTab = canvas.getByRole('tab', { name: 'Ledger' });
    await expect(indicator).toBeInTheDocument();
    await expect(ledgerTab).toHaveAttribute('data-tab-value', 'ledger');
    await expect(canvas.getByRole('tabpanel')).toHaveAttribute('data-sudosos-tab-panel', '');
    await userEvent.click(canvas.getByRole('tab', { name: 'Permissions' }));
    await expect(canvas.getByText('Assigned RBAC roles and scopes.')).toBeVisible();
    await userEvent.click(ledgerTab);
    await expect(canvas.getByText('Financial history.')).toBeVisible();
    await waitFor(
      () => {
        expect(indicator.style.transform).toBe(
          `translate3d(${ledgerTab.offsetLeft}px, 0px, 0px)`,
        );
      },
      { timeout: 3000 },
    );
    await userEvent.click(canvas.getByRole('tab', { name: 'Overview' }));
    await expect(canvas.getByText('Member account summary.')).toBeVisible();
    await waitFor(
      () => {
        expect(indicator.style.transform).toBe('translate3d(0px, 0px, 0px)');
      },
      { timeout: 3000 },
    );
  },
};
