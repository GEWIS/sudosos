import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ConfirmActions } from './ConfirmActions';

const onConfirm = fn();
const onCancel = fn();

const meta: Meta<typeof ConfirmActions> = {
  title: 'Backoffice/AccessControl/ConfirmActions',
  component: ConfirmActions,
  args: { pending: false, confirmLabel: 'Remove', cancelLabel: 'Cancel', onConfirm, onCancel },
  beforeEach: () => {
    onConfirm.mockClear();
    onCancel.mockClear();
  },
};

export default meta;
type Story = StoryObj<typeof ConfirmActions>;

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Remove' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const confirm = canvas.getByRole('button', { name: 'Remove' });
    await expect(confirm).toHaveAttribute('aria-busy', 'true');
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    confirm.click();
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};
