import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Switch, type SwitchProps } from './Switch';

const meta: Meta<typeof Switch> = {
  title: 'Primitives/Switch',
  component: Switch,
};

export default meta;
type Story = StoryObj<typeof Switch>;

function Controlled({ initial, ...props }: SwitchProps & { initial: boolean }) {
  const [checked, setChecked] = useState(initial);
  return <Switch aria-label="Purchase receipts" checked={checked} onCheckedChange={setChecked} {...props} />;
}

export const Off: Story = {
  render: () => <Controlled initial={false} />,
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: 'Purchase receipts' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  },
};

export const On: Story = {
  render: () => <Controlled initial />,
};

export const Pending: Story = {
  render: () => <Controlled initial pending />,
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: 'Purchase receipts' });
    await expect(toggle).toHaveAttribute('aria-busy', 'true');
    await expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await expect(toggle).toBeEnabled();
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(toggle).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(toggle).toHaveFocus();
  },
};

export const Disabled: Story = {
  render: () => <Controlled disabled initial={false} />,
};
