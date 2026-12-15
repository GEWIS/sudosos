import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Label } from './Label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from './Select';

const meta: Meta = {
  title: 'Primitives/Select',
};

export default meta;
type Story = StoryObj;

function CategorySelectDemo() {
  const [value, setValue] = useState('drinks');
  return (
    <div className="flex max-w-xs flex-col gap-1.5">
      <Label htmlFor="pos-category">Product category</Label>
      <Select onValueChange={setValue} value={value}>
        <SelectTrigger id="pos-category">
          <SelectValue placeholder="Choose a category" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Bar</SelectLabel>
            <SelectItem value="drinks">Drinks</SelectItem>
            <SelectItem value="snacks">Snacks</SelectItem>
          </SelectGroup>
          <SelectGroup>
            <SelectLabel>Events</SelectLabel>
            <SelectItem value="tickets">Event tickets</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground" data-testid="selected-category">
        Selected: {value}
      </p>
    </div>
  );
}

export const Default: Story = {
  render: () => <CategorySelectDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('combobox', { name: 'Product category' });
    await expect(trigger).toHaveTextContent('Drinks');

    await userEvent.click(trigger);
    const body = within(document.body);
    const snacksOption = await body.findByRole('option', { name: 'Snacks' });
    await userEvent.click(snacksOption);

    await expect(trigger).toHaveTextContent('Snacks');
    await expect(canvas.getByTestId('selected-category')).toHaveTextContent('Selected: snacks');

    // Keyboard navigation: ArrowDown + Enter selects the next option, Escape dismisses without changing.
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    await body.findByRole('option', { name: 'Event tickets' });
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(trigger).toHaveTextContent('Event tickets');
    await expect(canvas.getByTestId('selected-category')).toHaveTextContent('Selected: tickets');

    await userEvent.keyboard('{ArrowDown}');
    await body.findByRole('option', { name: 'Drinks' });
    await userEvent.keyboard('{Escape}');
    await expect(body.queryByRole('option', { name: 'Drinks' })).toBeNull();
    await expect(trigger).toHaveTextContent('Event tickets');
  },
};
