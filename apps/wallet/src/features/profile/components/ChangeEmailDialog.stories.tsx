import { createSudososI18n } from '@sudosos/i18n';
import { Button } from '@sudosos/ui';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ChangeEmailDialog } from './ChangeEmailDialog';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onSubmit = fn();

const meta: Meta<typeof ChangeEmailDialog> = {
  title: 'Wallet/Profile/ChangeEmailDialog',
  component: ChangeEmailDialog,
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
    problem: null,
    onSubmit,
    trigger: <Button variant="outline">Change email</Button>,
  },
  beforeEach: async () => {
    onSubmit.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof ChangeEmailDialog>;

function parts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'Change email' });
  const scope = within(dialog);
  return {
    dialog,
    currentPassword: scope.getByLabelText('Current password'),
    email: scope.getByLabelText('New email'),
    cancel: scope.getByRole('button', { name: 'Cancel' }),
    submit: scope.getByRole('button', { name: 'Change email' }),
  };
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const { currentPassword, email, submit } = parts(canvasElement);
    await expect(currentPassword).toHaveAttribute('type', 'password');
    await expect(currentPassword).toHaveAttribute('autocomplete', 'current-password');
    await expect(email).toHaveAttribute('type', 'email');
    await expect(email).toHaveAttribute('autocomplete', 'email');
    await expect(submit).toBeEnabled();
  },
};

export const IdleAsSheetOnPhone: Story = {
  name: 'Idle, as a sheet on a phone',
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    const { dialog, cancel, submit } = parts(canvasElement);
    await waitFor(() => expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0));
    await expect(dialog.getBoundingClientRect().width).toBe(view.innerWidth);
    for (const button of [cancel, submit]) {
      await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  },
};

export const Invalid: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, currentPassword, email, submit } = parts(canvasElement);
    await userEvent.type(currentPassword, 'Old!Pass1');
    await userEvent.type(email, 'lotte@example');
    await userEvent.click(submit);
    await waitFor(() => expect(within(dialog).getByText('Enter a valid email address.')).toBeVisible());
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveValue('lotte@example');
    await userEvent.clear(email);
    await userEvent.type(email, `${'a'.repeat(60)}@example.test`);
    await userEvent.click(submit);
    await waitFor(() => expect(within(dialog).getByText('Use at most 64 characters.')).toBeVisible());
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const { currentPassword, email, cancel, submit } = parts(canvasElement);
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await expect(cancel).toBeDisabled();
    await expect(currentPassword).toHaveAttribute('readonly');
    await expect(email).toHaveAttribute('readonly');
    await userEvent.type(email, 'a{Enter}');
    await expect(email).toHaveValue('');
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Taken: Story = {
  name: 'Address already in use',
  args: { problem: 'email.taken' },
  play: async ({ canvasElement }) => {
    const { dialog, currentPassword, email, submit } = parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'This email address is already in use by another account.',
    );
    await userEvent.type(currentPassword, 'Old!Pass1');
    await userEvent.type(email, 'lotte');
    await userEvent.click(submit);
    await waitFor(() => expect(within(dialog).getByText('Enter a valid email address.')).toBeVisible());
    await expect(within(dialog).queryByRole('alert')).toBeNull();
  },
};

export const WrongPassword: Story = {
  name: 'Current password is incorrect',
  args: { problem: 'password.currentPasswordWrong' },
  play: async ({ canvasElement }) => {
    await expect(within(parts(canvasElement).dialog).getByRole('alert')).toHaveTextContent(
      'Your current password is incorrect.',
    );
  },
};

export const Failed: Story = {
  args: { problem: 'saveFailed' },
  play: async ({ canvasElement }) => {
    const { dialog, currentPassword, email, submit } = parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await userEvent.type(currentPassword, 'Old!Pass1');
    await userEvent.type(email, 'lotte@example.test');
    await userEvent.click(submit);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Old!Pass1', 'lotte@example.test'));
    await expect(email).toHaveValue('lotte@example.test');
  },
};

export const Dutch: Story = {
  name: 'Idle in Dutch',
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'E-mailadres wijzigen' });
      await waitFor(() => expect(within(dialog).getByLabelText('Huidig wachtwoord')).toBeVisible());
      await expect(within(dialog).getByLabelText('Nieuw e-mailadres')).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
