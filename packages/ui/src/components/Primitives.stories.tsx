import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Alert } from './Alert';
import { Checkbox } from './Checkbox';
import { FormField } from './FormField';
import { Input } from './Input';
import { Label } from './Label';
import { Textarea } from './Textarea';

const meta: Meta = {
  title: 'Primitives/Forms',
};

export default meta;
type Story = StoryObj;

export const LabelledInput: Story = {
  render: () => (
    <div className="flex max-w-sm flex-col gap-1.5">
      <Label htmlFor="labelled-email">Email</Label>
      <Input id="labelled-email" type="email" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('Email'));
    await expect(canvas.getByRole('textbox', { name: 'Email' })).toHaveFocus();
  },
};

function ConsentCheckbox() {
  const [checked, setChecked] = useState(false);
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        checked={checked}
        id="consent"
        onCheckedChange={(value) => setChecked(value === true)}
      />
      <Label htmlFor="consent">I allow extensive data processing</Label>
    </div>
  );
}

export const CheckboxToggle: Story = {
  render: () => <ConsentCheckbox />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const checkbox = canvas.getByRole('checkbox', { name: 'I allow extensive data processing' });
    await expect(checkbox).not.toBeChecked();
    await userEvent.click(checkbox);
    await expect(checkbox).toBeChecked();
    await userEvent.click(canvas.getByText('I allow extensive data processing'));
    await expect(checkbox).not.toBeChecked();
  },
};

export const FieldWithError: Story = {
  render: () => (
    <FormField
      className="max-w-sm"
      description="Use at least 8 characters."
      error="Password is required"
      id="field-password"
      label="Password"
    >
      <Input type="password" />
    </FormField>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText('Password');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAccessibleDescription('Use at least 8 characters. Password is required');
  },
};

export const MultiLineField: Story = {
  render: () => (
    <FormField className="max-w-sm" description="Use Markdown." id="field-message" label="Message">
      <Textarea />
    </FormField>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const textarea = canvas.getByRole('textbox', { name: 'Message' });
    await expect(textarea).toHaveAccessibleDescription('Use Markdown.');
    await userEvent.type(textarea, 'First{Enter}Second');
    await expect(textarea).toHaveValue('First\nSecond');
  },
};

export const Alerts: Story = {
  render: () => (
    <div className="flex max-w-md flex-col gap-3">
      <Alert title="Maintenance">SudoSOS is in maintenance mode.</Alert>
      <Alert title="Saved" variant="success">
        Your password was changed.
      </Alert>
      <Alert title="Check the till" variant="warning">
        Only confirm if you are standing at this till.
      </Alert>
      <Alert layout="banner" title="Maintenance" variant="warning">
        Only administrators can sign in until maintenance is over.
      </Alert>
      <Alert variant="destructive">Invalid email or password.</Alert>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Invalid email or password.');
    await expect(canvas.getAllByRole('status')).toHaveLength(4);
  },
};
