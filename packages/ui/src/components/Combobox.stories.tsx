import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Combobox, type ComboboxOption, type ComboboxStatus } from './Combobox';

const meta: Meta = {
  title: 'Primitives/Combobox',
};

export default meta;
type Story = StoryObj;

const people: readonly ComboboxOption[] = [
  { value: '101', label: 'Alice Jansen', description: 'm7001' },
  { value: '102', label: 'Bram de Vries', description: 'm7002' },
  { value: '103', label: 'Chris Bakker', description: 'm7003' },
  { value: '104', label: 'Daan Visser', description: 'E104' },
];

const peopleWithRoleHolder: readonly ComboboxOption[] = people.map((person) =>
  person.value === '102' ? { ...person, disabledReason: 'Has this role' } : person,
);

const retried = fn();

function PersonPicker({
  status,
  results = people,
  initialInputValue = '',
  initialValue = null,
  disabled,
  onRetry,
}: {
  status: ComboboxStatus;
  results?: readonly ComboboxOption[];
  initialInputValue?: string;
  initialValue?: string | null;
  disabled?: boolean;
  onRetry?: () => void;
}) {
  const [inputValue, setInputValue] = useState(initialInputValue);
  const [value, setValue] = useState(initialValue);
  const query = inputValue.trim().toLowerCase();
  const options = results.filter(
    (person) => person.label.toLowerCase().includes(query) || person.description?.toLowerCase().includes(query),
  );
  return (
    <div className="flex max-w-sm flex-col gap-3">
      <p className="text-xs text-muted-foreground" data-testid="selected-person">
        Selected: {value ?? 'nobody'}
      </p>
      <Combobox
        disabled={disabled}
        emptyText="No one matches this search."
        errorText="Could not search people."
        inputValue={inputValue}
        label="Person"
        loadingText="Searching people…"
        onInputChange={setInputValue}
        onRetry={onRetry}
        onValueChange={setValue}
        options={options}
        placeholder="Name or member number"
        retryLabel="Try again"
        status={status}
        value={value}
      />
    </div>
  );
}

function parts(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  return {
    canvas,
    input: canvas.getByRole('combobox', { name: 'Person' }),
    selected: canvas.getByTestId('selected-person'),
  };
}

async function popupSettled(canvasElement: HTMLElement) {
  const popup = canvasElement.querySelector<HTMLElement>('[data-side]')!;
  await waitFor(() => expect(popup.style.animation).not.toBe('none'));
  await Promise.all(popup.getAnimations().map((animation) => animation.finished));
}

export const Idle: Story = {
  render: () => <PersonPicker status="idle" />,
  play: async ({ canvasElement }) => {
    const { canvas, input } = parts(canvasElement);
    await userEvent.type(input, 'Ali');
    await expect(input).toHaveValue('Ali');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.queryByRole('listbox')).toBeNull();
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

export const Loading: Story = {
  render: () => <PersonPicker status="loading" />,
  play: async ({ canvasElement }) => {
    const { canvas, input } = parts(canvasElement);
    await userEvent.type(input, 'Ali');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(canvas.getByRole('status')).toHaveTextContent('Searching people…');
    await expect(input).toHaveFocus();
    await popupSettled(canvasElement);
  },
};

export const Empty: Story = {
  render: () => <PersonPicker results={[]} status="ready" />,
  play: async ({ canvasElement }) => {
    const { canvas, input } = parts(canvasElement);
    await userEvent.type(input, 'Zoë');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(canvas.getByRole('status')).toHaveTextContent('No one matches this search.');
    await expect(canvas.queryByRole('listbox')).toBeNull();
    await popupSettled(canvasElement);
  },
};

export const ErrorWithRetry: Story = {
  render: () => <PersonPicker onRetry={retried} status="error" />,
  play: async ({ canvasElement }) => {
    retried.mockClear();
    const { canvas, input } = parts(canvasElement);
    await userEvent.click(input);
    await expect(canvas.getByRole('status')).toHaveTextContent('Could not search people.');
    const retry = canvas.getByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    await expect(retried).toHaveBeenCalledTimes(1);
    await expect(input).toHaveFocus();

    await userEvent.tab();
    await expect(retry).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(retried).toHaveBeenCalledTimes(2);
    await expect(input).toHaveFocus();
    await popupSettled(canvasElement);
  },
};

export const Loaded: Story = {
  render: () => <PersonPicker status="ready" />,
  play: async ({ canvasElement }) => {
    const { canvas, input, selected } = parts(canvasElement);
    await userEvent.type(input, 'a');
    const listbox = canvas.getByRole('listbox', { name: 'Person' });
    await expect(within(listbox).getAllByRole('option')).toHaveLength(4);
    await expect(input).not.toHaveAttribute('aria-activedescendant');

    await userEvent.keyboard('{ArrowDown}');
    const alice = canvas.getByRole('option', { name: /Alice Jansen/ });
    await expect(input).toHaveAttribute('aria-activedescendant', alice.id);
    await userEvent.keyboard('{ArrowDown}');
    const bram = canvas.getByRole('option', { name: /Bram de Vries/ });
    await expect(input).toHaveAttribute('aria-activedescendant', bram.id);
    await expect(input).toHaveFocus();

    await userEvent.keyboard('{Enter}');
    await expect(input).toHaveValue('Bram de Vries');
    await expect(selected).toHaveTextContent('Selected: 102');
    await expect(input).toHaveAttribute('aria-expanded', 'false');

    await userEvent.keyboard('{Home}');
    await expect(input).toHaveProperty('selectionStart', 0);
    await userEvent.keyboard('{End}');
    await expect(input).toHaveProperty('selectionStart', 'Bram de Vries'.length);

    await userEvent.keyboard('{ArrowDown}');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toHaveValue('Bram de Vries');
    await expect(selected).toHaveTextContent('Selected: 102');

    await userEvent.keyboard('{Escape}');
    await expect(input).toHaveValue('');
    await expect(selected).toHaveTextContent('Selected: nobody');
  },
};

export const WithDisabledOption: Story = {
  name: 'With a person who already has the role',
  render: () => <PersonPicker results={peopleWithRoleHolder} status="ready" />,
  play: async ({ canvasElement }) => {
    const { canvas, input, selected } = parts(canvasElement);
    await userEvent.click(input);
    const alice = canvas.getByRole('option', { name: /Alice Jansen/ });
    const bram = canvas.getByRole('option', { name: /Bram de Vries/ });
    const chris = canvas.getByRole('option', { name: /Chris Bakker/ });
    await expect(bram).toHaveAttribute('aria-disabled', 'true');
    await expect(bram).toHaveTextContent('Has this role');

    await userEvent.keyboard('{ArrowDown}');
    await expect(input).toHaveAttribute('aria-activedescendant', alice.id);
    await userEvent.keyboard('{ArrowDown}');
    await expect(input).toHaveAttribute('aria-activedescendant', chris.id);
    await userEvent.keyboard('{ArrowUp}');
    await expect(input).toHaveAttribute('aria-activedescendant', alice.id);

    await userEvent.click(bram);
    await expect(selected).toHaveTextContent('Selected: nobody');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(input).toHaveFocus();

    await userEvent.click(chris);
    await expect(input).toHaveValue('Chris Bakker');
    await expect(selected).toHaveTextContent('Selected: 103');
    await expect(input).toHaveFocus();
  },
};

export const Selected: Story = {
  render: () => <PersonPicker initialInputValue="Chris Bakker" initialValue="103" status="ready" />,
  play: async ({ canvasElement }) => {
    const { canvas, input, selected } = parts(canvasElement);
    await expect(input).toHaveValue('Chris Bakker');
    await userEvent.click(input);
    const chris = canvas.getByRole('option', { name: /Chris Bakker/ });
    await expect(chris).toHaveAttribute('aria-selected', 'true');

    await userEvent.keyboard('{End}{Backspace}');
    await expect(input).toHaveValue('Chris Bakke');
    await expect(selected).toHaveTextContent('Selected: nobody');
    await expect(canvas.getByRole('option', { name: /Chris Bakker/ })).toHaveAttribute('aria-selected', 'false');
    await popupSettled(canvasElement);
  },
};

export const Disabled: Story = {
  render: () => <PersonPicker disabled initialInputValue="Chris Bakker" initialValue="103" status="ready" />,
  play: async ({ canvasElement }) => {
    const { canvas, input } = parts(canvasElement);
    await expect(input).toBeDisabled();
    await expect(input).toHaveValue('Chris Bakker');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.queryByRole('listbox')).toBeNull();
  },
};
