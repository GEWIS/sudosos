import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Alert } from './Alert';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';

const onConfirm = fn();
const onOpenChange = fn();

const meta: Meta<typeof ConfirmDialog> = {
  title: 'Primitives/ConfirmDialog',
  component: ConfirmDialog,
  args: {
    open: true,
    title: 'Delete Borrel fridge?',
    description: 'Tills can no longer sell from this container. Past sales stay as they are.',
    cancelLabel: 'Cancel',
    confirmLabel: 'Delete container',
    pendingLabel: 'Deleting...',
    closeLabel: 'Close',
    onConfirm,
    onOpenChange,
  },
  beforeEach: () => {
    onConfirm.mockClear();
    onOpenChange.mockClear();
  },
};

export default meta;
type Story = StoryObj<typeof ConfirmDialog>;

function openDialog(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body).findByRole('dialog', {
    name: 'Delete Borrel fridge?',
  });
}

export const Destructive: Story = {
  play: async ({ canvasElement }) => {
    const dialog = within(await openDialog(canvasElement));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus());
    await userEvent.click(dialog.getByRole('button', { name: 'Delete container' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  },
};

export const Primary: Story = {
  args: { tone: 'primary', confirmLabel: 'Turn on maintenance' },
};

export const WithProblem: Story = {
  args: {
    children: <Alert variant="destructive">The container could not be deleted. Try again.</Alert>,
  },
};

export const Blocked: Story = {
  args: { confirmDisabled: true },
  play: async ({ canvasElement }) => {
    const dialog = within(await openDialog(canvasElement));
    expect(dialog.getByRole('button', { name: 'Delete container' })).toBeDisabled();
  },
};

function SlowDelete() {
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog
      busy={busy}
      cancelLabel="Cancel"
      closeLabel="Close"
      confirmLabel="Delete container"
      description="Tills can no longer sell from this container."
      onConfirm={() => {
        onConfirm();
        setBusy(true);
      }}
      onOpenChange={onOpenChange}
      open
      pendingLabel="Deleting..."
      title="Delete Borrel fridge?"
    />
  );
}

export const Busy: Story = {
  name: 'keeps focus, stays open and sends once while the request runs',
  render: () => <SlowDelete />,
  play: async ({ canvasElement }) => {
    const element = await openDialog(canvasElement);
    const dialog = within(element);
    await userEvent.click(dialog.getByRole('button', { name: 'Delete container' }));
    const confirm = await dialog.findByRole('button', { name: 'Deleting...' });
    expect(confirm).toHaveFocus();
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    confirm.click();
    await userEvent.keyboard('{Enter}{Escape}');
    dialog.getByRole('button', { name: 'Close' }).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(element).toHaveAttribute('data-state', 'open');
  },
};

function Triggered() {
  const [open, setOpen] = useState(false);
  return (
    <ConfirmDialog
      cancelLabel="Cancel"
      closeLabel="Close"
      confirmLabel="Delete container"
      description="Tills can no longer sell from this container."
      layout="sheet"
      onConfirm={onConfirm}
      onOpenChange={setOpen}
      open={open}
      title="Delete Borrel fridge?"
      trigger={<Button variant="outline">Delete</Button>}
    />
  );
}

export const SheetOnPhone: Story = {
  name: 'opens as a sheet from its trigger and returns focus to it',
  globals: { viewport: { value: 'phone' } },
  render: () => <Triggered />,
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Delete' });
    await userEvent.click(trigger);
    const dialog = within(await openDialog(canvasElement));
    for (const name of ['Cancel', 'Delete container']) {
      expect(
        dialog.getByRole('button', { name }).getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(44);
    }
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
