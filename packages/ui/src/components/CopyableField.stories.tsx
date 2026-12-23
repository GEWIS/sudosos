import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, spyOn, userEvent, within } from 'storybook/test';
import { CopyableField, type CopyableFieldProps } from './CopyableField';

const meta: Meta<typeof CopyableField> = {
  title: 'Primitives/CopyableField',
  component: CopyableField,
};

export default meta;
type Story = StoryObj<typeof CopyableField>;

function Controlled(props: Pick<CopyableFieldProps, 'label' | 'value' | 'mono'>) {
  const [copied, setCopied] = useState(false);
  return (
    <CopyableField
      {...props}
      copied={copied}
      labels={{ copy: 'Copy', copied: 'Copied', copyField: `Copy ${props.label}` }}
      onCopy={() => setCopied(true)}
    />
  );
}

export const Copies: Story = {
  render: () => <Controlled label="Account holder" value="B. van den Berg" />,
  beforeEach: () => {
    spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Copy Account holder' });
    await userEvent.click(button);
    await expect(navigator.clipboard.writeText).toHaveBeenCalledWith('B. van den Berg');
    await expect(button).toHaveTextContent('Copied');
    await expect(button).toHaveFocus();
  },
};

export const ClipboardRejected: Story = {
  render: () => <Controlled label="IBAN" mono value="NL22 ABNA 0528195913" />,
  beforeEach: () => {
    spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
  },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Copy IBAN' });
    await userEvent.click(button);
    await expect(button).toHaveTextContent('Copy');
    await expect(button).not.toHaveTextContent('Copied');
  },
};

export const LongValue: Story = {
  render: () => (
    <div className="max-w-xs">
      <Controlled
        label="Payment link"
        mono
        value="https://sudosos.gewis.nl/payment-request/0b8f6c2e-4d1a-4f7b-9c3e-2a5d8e1f7b90"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const field = canvasElement.querySelector<HTMLElement>('.max-w-xs')!;
    await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth);
  },
};
