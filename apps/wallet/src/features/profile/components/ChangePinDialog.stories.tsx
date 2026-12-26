import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ChangePinDialog } from './ChangePinDialog';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onSubmit = fn();

const meta: Meta<typeof ChangePinDialog> = {
  title: 'Wallet/Profile/ChangePinDialog',
  component: ChangePinDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange: fn(),
    pending: false,
    failed: false,
    onSubmit,
    trigger: <button type="button">Change PIN</button>,
  },
  beforeEach: async () => {
    onSubmit.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof ChangePinDialog>;

function parts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'Change PIN' });
  const scope = within(dialog);
  return {
    dialog,
    pin: scope.getByLabelText('New PIN'),
    repeat: scope.getByLabelText('Repeat new PIN'),
    submit: scope.getByRole('button', { name: 'Change PIN' }),
  };
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const { pin, repeat, submit } = parts(canvasElement);
    for (const field of [pin, repeat]) {
      await expect(field).toHaveAttribute('inputmode', 'numeric');
      await expect(field).toHaveAttribute('autocomplete', 'new-password');
    }
    await expect(submit).toBeEnabled();
  },
};

export const IdleAsSheetOnPhone: Story = {
  name: 'Idle, as a sheet on a phone',
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    const { dialog, submit } = parts(canvasElement);
    await waitFor(() => expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0));
    await expect(dialog.getBoundingClientRect().width).toBe(view.innerWidth);
    await expect(submit.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  },
};

export const Invalid: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, pin, repeat, submit } = parts(canvasElement);
    await userEvent.type(pin, '12a4');
    await userEvent.type(repeat, '123');
    await userEvent.click(submit);
    await expect(await within(dialog).findAllByText('Use exactly 4 digits.')).toHaveLength(2);
    await expect(pin).toHaveAttribute('aria-invalid', 'true');
    await userEvent.clear(pin);
    await userEvent.type(pin, '1357');
    await userEvent.clear(repeat);
    await userEvent.type(repeat, '1358');
    await userEvent.click(submit);
    await waitFor(() => expect(within(dialog).getByText('The PINs do not match.')).toBeVisible());
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const { pin, repeat, submit } = parts(canvasElement);
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await expect(pin).toHaveAttribute('readonly');
    await userEvent.type(repeat, '1{Enter}');
    await expect(repeat).toHaveValue('');
    await expect(onSubmit).not.toHaveBeenCalled();
    await expect(within(parts(canvasElement).dialog).queryByText('Use exactly 4 digits.')).toBeNull();
  },
};

export const Failed: Story = {
  args: { failed: true },
  play: async ({ canvasElement }) => {
    const { dialog, pin, repeat, submit } = parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await userEvent.type(pin, '1357');
    await userEvent.type(repeat, '1357');
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledWith('1357');
    await expect(pin).toHaveValue('1357');
    await expect(repeat).toHaveValue('1357');
  },
};

export const Dutch: Story = {
  name: 'Idle in Dutch',
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Pincode wijzigen' });
      await waitFor(() => expect(within(dialog).getByLabelText('Herhaal nieuwe pincode')).toBeVisible());
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
