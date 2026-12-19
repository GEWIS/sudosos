import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { SettingsRowButton } from './SettingsRow';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onSubmit = fn();
const RULE = 'At least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol.';

const meta: Meta<typeof ChangePasswordDialog> = {
  title: 'Wallet/Profile/ChangePasswordDialog',
  component: ChangePasswordDialog,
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
    trigger: <SettingsRowButton chevron="right" name="Password" value="For signing in with your email" />,
  },
  beforeEach: async () => {
    onSubmit.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof ChangePasswordDialog>;

function parts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'Change password' });
  const scope = within(dialog);
  return {
    dialog,
    currentPassword: scope.getByLabelText('Current password'),
    password: scope.getByLabelText('New password'),
    repeat: scope.getByLabelText('Repeat new password'),
    submit: scope.getByRole('button', { name: 'Change password' }),
  };
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const { currentPassword, password, repeat, submit } = parts(canvasElement);
    await expect(currentPassword).toHaveAttribute('type', 'password');
    await expect(currentPassword).toHaveAttribute('autocomplete', 'current-password');
    for (const field of [password, repeat]) {
      await expect(field).toHaveAttribute('type', 'password');
      await expect(field).toHaveAttribute('autocomplete', 'new-password');
    }
    await expect(password).toHaveAccessibleDescription(RULE);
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
    const { dialog, currentPassword, password, repeat, submit } = parts(canvasElement);
    await userEvent.type(currentPassword, 'Old!Pass1');
    await userEvent.type(password, 'password');
    await userEvent.type(repeat, 'password');
    await userEvent.click(submit);
    await waitFor(() => expect(password).toHaveAttribute('aria-invalid', 'true'));
    await expect(password).toHaveAccessibleDescription(RULE);
    await expect(within(dialog).getAllByText(RULE)).toHaveLength(1);
    await expect(password).toHaveValue('password');
    await userEvent.clear(password);
    await userEvent.type(password, 'Str0ng!Pass');
    await userEvent.clear(repeat);
    await userEvent.type(repeat, 'Str0ng!Pas');
    await userEvent.click(submit);
    await expect(await within(dialog).findByText('The passwords do not match.')).toBeVisible();
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const { password, repeat, submit } = parts(canvasElement);
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await expect(password).toHaveAttribute('readonly');
    await userEvent.type(repeat, 'a{Enter}');
    await expect(repeat).toHaveValue('');
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { failed: true },
  play: async ({ canvasElement }) => {
    const { dialog, currentPassword, password, repeat, submit } = parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await userEvent.type(currentPassword, 'Old!Pass1');
    await userEvent.type(password, 'Str0ng!Pass');
    await userEvent.type(repeat, 'Str0ng!Pass');
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledWith('Old!Pass1', 'Str0ng!Pass');
    await expect(currentPassword).toHaveValue('Old!Pass1');
    await expect(password).toHaveValue('Str0ng!Pass');
    await expect(repeat).toHaveValue('Str0ng!Pass');
  },
};

export const WrongCurrentPassword: Story = {
  args: { failed: true, wrongCurrentPassword: true },
  play: async ({ canvasElement }) => {
    const { dialog } = parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent('Your current password is incorrect.');
  },
};

export const Dutch: Story = {
  name: 'Idle in Dutch',
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Wachtwoord wijzigen' });
      await waitFor(() => expect(within(dialog).getByLabelText('Herhaal nieuw wachtwoord')).toBeVisible());
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
