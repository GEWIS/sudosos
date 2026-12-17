import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { RadioGroup, type RadioGroupProps } from './RadioGroup';

type Receipts = 'never' | 'chargedByOther' | 'own' | 'always';

const english = [
  { value: 'never', label: 'Never' },
  { value: 'chargedByOther', label: 'Only when someone else charges me' },
  { value: 'own', label: 'Only for my own purchases' },
  { value: 'always', label: 'Always' },
] as const;

const dutch = [
  { value: 'never', label: 'Nooit' },
  { value: 'chargedByOther', label: 'Alleen als iemand voor mij afrekent' },
  { value: 'own', label: 'Alleen voor mijn eigen aankopen' },
  { value: 'always', label: 'Altijd' },
] as const;

const meta: Meta = {
  title: 'Primitives/RadioGroup',
};

export default meta;
type Story = StoryObj;

const changed = fn();

function Controlled({
  initial,
  ...props
}: Omit<RadioGroupProps<Receipts>, 'value' | 'onValueChange' | 'options' | 'legend' | 'labelledBy'> & {
  initial: Receipts | null;
  options?: RadioGroupProps<Receipts>['options'];
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="max-w-md">
      <RadioGroup
        legend="Email receipts"
        onValueChange={(next) => {
          changed(next);
          setValue(next);
        }}
        options={english}
        value={value}
        {...props}
      />
    </div>
  );
}

export const Default: Story = {
  render: () => <Controlled initial="never" />,
  play: async ({ canvasElement }) => {
    changed.mockClear();
    const canvas = within(canvasElement);
    const group = canvas.getByRole('radiogroup', { name: 'Email receipts' });
    await expect(within(group).getAllByRole('radio')).toHaveLength(4);
    await expect(canvas.getByRole('radio', { name: 'Never' })).toBeChecked();
    await userEvent.click(canvas.getByText('Only for my own purchases'));
    await expect(canvas.getByRole('radio', { name: 'Only for my own purchases' })).toBeChecked();
    await expect(changed).toHaveBeenLastCalledWith('own');
    canvas.getByRole('radio', { name: 'Only for my own purchases' }).focus();
    await userEvent.keyboard('{ArrowDown>}');
    await expect(canvas.getByRole('radio', { name: 'Always' })).toHaveFocus();
    await waitFor(() => expect(canvas.getByRole('radio', { name: 'Always' })).toBeChecked());
    await userEvent.keyboard('{/ArrowDown}');
  },
};

export const TouchTargets: Story = {
  name: 'Every answer is at least 44 px high',
  globals: { viewport: { value: 'phone' } },
  render: () => <Controlled initial="own" />,
  play: async ({ canvasElement }) => {
    for (const radio of within(canvasElement).getAllByRole('radio')) {
      const row = radio.closest('label');
      await expect(row?.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  },
};

export const NothingChosen: Story = {
  render: () => <Controlled initial={null} />,
  play: async ({ canvasElement }) => {
    for (const radio of within(canvasElement).getAllByRole('radio')) await expect(radio).not.toBeChecked();
  },
};

export const Pending: Story = {
  render: () => <Controlled initial="always" pending />,
  play: async ({ canvasElement }) => {
    changed.mockClear();
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('radiogroup')).toHaveAttribute('aria-busy', 'true');
    const never = canvas.getByRole('radio', { name: 'Never' });
    await expect(never).toBeEnabled();
    await expect(never).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(never);
    await expect(changed).not.toHaveBeenCalled();
    await expect(canvas.getByRole('radio', { name: 'Always' })).toBeChecked();
    await expect(never).toHaveFocus();
  },
};

export const Disabled: Story = {
  name: 'Disabled without the grant to change',
  render: () => <Controlled disabled initial="own" />,
  play: async ({ canvasElement }) => {
    for (const radio of within(canvasElement).getAllByRole('radio')) await expect(radio).toBeDisabled();
  },
};

export const LongDutchAtPhoneWidth: Story = {
  name: 'Dutch answers at phone width',
  globals: { viewport: { value: 'phone' } },
  render: () => <Controlled initial="chargedByOther" options={dutch} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('radio', { name: 'Alleen als iemand voor mij afrekent' })).toBeChecked();
  },
};
