import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { DatePicker } from './DatePicker';
import { Label } from './Label';

const labels = {
  placeholder: 'dd/mm/yyyy',
  open: 'Open calendar',
  calendar: 'Choose a date',
  previousYear: 'Previous year',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  nextYear: 'Next year',
  time: 'Time',
};

function Example({
  initial,
  withTime,
  clearable,
  max,
}: {
  initial: string;
  withTime?: boolean;
  clearable?: boolean;
  max?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="grid w-64 gap-1.5 p-6">
      <Label htmlFor="date">Date</Label>
      <DatePicker
        clearable={clearable}
        id="date"
        labels={labels}
        locale="en"
        max={max}
        onValueChange={setValue}
        value={value}
        withTime={withTime}
      />
      <output>{value}</output>
    </div>
  );
}

const meta: Meta<typeof Example> = { title: 'Primitives/DatePicker', component: Example };

export default meta;
type Story = StoryObj<typeof meta>;

export const Day: Story = {
  args: { initial: '2026-03-10', max: '2026-03-20' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Open calendar' }));
    await waitFor(() =>
      expect(body.getByRole('button', { name: 'Tuesday, March 10, 2026' })).toHaveFocus(),
    );
    await expect(body.getByRole('button', { name: 'Next month' })).toBeDisabled();
    await expect(body.getByRole('button', { name: 'Saturday, March 21, 2026' })).toBeDisabled();
    await userEvent.keyboard('{ArrowDown}{ArrowRight}{Enter}');
    await expect(canvas.getByRole('textbox')).toHaveValue('18/03/2026');
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
  },
};

export const ClampedToMax: Story = {
  args: { initial: '2026-03-28', max: '2026-03-20' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Open calendar' }));
    const maxButton = body.getByRole('button', { name: 'Friday, March 20, 2026' });
    await waitFor(() => expect(maxButton).toHaveFocus());
    await userEvent.keyboard('{ArrowRight}');
    const prevMonth = body.getByRole('button', { name: 'Previous month' });
    await userEvent.click(prevMonth);
    await expect(prevMonth).toHaveFocus();
    await userEvent.click(body.getByRole('button', { name: 'Next month' }));
    await expect(maxButton).toHaveAttribute('tabindex', '0');
  },
};

export const DayAndTime: Story = {
  args: { initial: '2026-03-10T09:30', withTime: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const field = canvas.getByRole('textbox', { name: 'Date' });
    await expect(field).toHaveValue('10/03/2026 09:30');
    await userEvent.click(canvas.getByRole('button', { name: 'Open calendar' }));
    await userEvent.click(await body.findByRole('button', { name: 'Previous month' }));
    await userEvent.click(body.getByRole('button', { name: 'Sunday, February 1, 2026' }));
    const time = body.getByRole('textbox', { name: 'Time' });
    await userEvent.clear(time);
    await userEvent.type(time, '23:45');
    await expect(canvas.getByText('2026-02-01T23:45')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await expect(field).toHaveValue('01/02/2026 23:45');
  },
};

export const NotClearable: Story = {
  args: { initial: '2026-03-10', clearable: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('textbox');
    await userEvent.clear(field);
    await expect(field).toHaveValue('');
    await expect(canvas.getByText('2026-03-10')).toBeInTheDocument();
    await userEvent.tab();
    await expect(field).toHaveValue('10/03/2026');
    await userEvent.clear(field);
    await userEvent.type(field, '12/03/2026');
    await expect(canvas.getByText('2026-03-12')).toBeInTheDocument();
  },
};

export const Typing: Story = {
  args: { initial: '2026-03-10' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('textbox') as HTMLInputElement;
    await userEvent.clear(field);
    await userEvent.type(field, '31/02/2026');
    await userEvent.tab();
    await expect(field).toHaveValue('');
    await userEvent.type(field, '5-4-2026');
    await expect(canvas.getByText('2026-04-05')).toBeInTheDocument();
    await userEvent.tab();
    await expect(field).toHaveValue('05/04/2026');
    await userEvent.click(field);
    field.setSelectionRange(0, 2);
    await userEvent.keyboard('25');
    await expect(canvas.getByText('2026-04-25')).toBeInTheDocument();
    await userEvent.tab();
    await expect(field).toHaveValue('25/04/2026');
  },
};
