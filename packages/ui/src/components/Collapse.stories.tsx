import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Collapse } from './Collapse';

const meta: Meta<typeof Collapse> = {
  title: 'Primitives/Collapse',
  component: Collapse,
};

export default meta;
type Story = StoryObj<typeof Collapse>;

function Disclosure({ initial }: { initial: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="grid max-w-sm gap-2">
      <button aria-controls="details" aria-expanded={open} type="button" onClick={() => setOpen(!open)}>
        View account details
      </button>
      <Collapse id="details" open={open}>
        <p className="py-3">Age check: 18 or older</p>
      </Collapse>
      <p>Below the panel</p>
    </div>
  );
}

export const Closed: Story = {
  render: () => <Disclosure initial={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText('Age check: 18 or older')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'View account details' }));
    await waitFor(() => expect(canvas.getByText('Age check: 18 or older')).toBeVisible());
    await userEvent.click(canvas.getByRole('button', { name: 'View account details' }));
    await waitFor(() => expect(canvas.queryByText('Age check: 18 or older')).toBeNull());
  },
};

export const Open: Story = {
  render: () => <Disclosure initial />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Age check: 18 or older')).toBeVisible();
  },
};
