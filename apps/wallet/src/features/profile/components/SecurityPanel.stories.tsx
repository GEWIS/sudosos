import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { SecurityPanel, type SecurityPanelProps } from './SecurityPanel';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onPinOpenChange = fn();
const onPasswordOpenChange = fn();
const onEmailOpenChange = fn();
const onUnlinkOpenChange = fn();
const onPinSubmit = fn();
const onPasswordSubmit = fn();
const onEmailSubmit = fn();
const onUnlinkConfirm = fn();

const pin = {
  open: false,
  onOpenChange: onPinOpenChange,
  pending: false,
  failed: false,
  onSubmit: onPinSubmit,
};
const password = {
  open: false,
  onOpenChange: onPasswordOpenChange,
  pending: false,
  failed: false,
  onSubmit: onPasswordSubmit,
};
const email = {
  open: false,
  onOpenChange: onEmailOpenChange,
  pending: false,
  problem: null,
  onSubmit: onEmailSubmit,
};
const unlink = {
  open: false,
  onOpenChange: onUnlinkOpenChange,
  pending: false,
  failed: false,
  onConfirm: onUnlinkConfirm,
};

const member: SecurityPanelProps = {
  loading: false,
  pin,
  unlink,
  password: null,
  email: null,
  notice: null,
  passwordChanged: false,
  emailChangedTo: null,
};
const local: SecurityPanelProps = { ...member, password, email };

const meta: Meta<typeof SecurityPanel> = {
  title: 'Wallet/Profile/SecurityPanel',
  component: SecurityPanel,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-md">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: member,
  beforeEach: async () => {
    onPinOpenChange.mockClear();
    onPasswordOpenChange.mockClear();
    onEmailOpenChange.mockClear();
    onUnlinkOpenChange.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof SecurityPanel>;

export const MemberActions: Story = {
  name: 'Member: PIN and card actions',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const changePin = canvas.getByRole('button', { name: 'Change PIN' });
    const unlinkButton = canvas.getByRole('button', { name: 'Unlink card' });
    await expect(changePin).toHaveAccessibleDescription('The 4 digits you type at the till.');
    await expect(unlinkButton).toHaveAccessibleDescription('You can link a card again at the till.');
    await expect(changePin.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expect(unlinkButton.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expect(canvas.queryByRole('button', { name: 'Change password' })).toBeNull();
    await userEvent.click(changePin);
    await expect(onPinOpenChange).toHaveBeenCalledWith(true);
    await expect(canvas.getByRole('status')).toBeEmptyDOMElement();
  },
};

export const LocalActions: Story = {
  name: 'Local account: PIN, password, email and card actions',
  args: local,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Change password' })).toHaveAccessibleDescription(
      'For signing in with your email',
    );
    await expect(canvas.getByRole('button', { name: 'Change email' })).toHaveAccessibleDescription(
      'For signing in, receipts and reminders',
    );
    await expect(canvas.getByRole('button', { name: 'Unlink card' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Change password' }));
    await expect(onPasswordOpenChange).toHaveBeenCalledWith(true);
    await userEvent.click(canvas.getByRole('button', { name: 'Change email' }));
    await expect(onEmailOpenChange).toHaveBeenCalledWith(true);
  },
};

export const WithoutUnlink: Story = {
  name: 'Without the grant to unlink',
  args: { ...member, unlink: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Unlink card' })).toBeNull();
  },
};

export const Loading: Story = {
  args: { ...member, loading: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

export const PinChanged: Story = {
  name: 'Notice: PIN changed',
  args: { ...member, notice: 'pinChanged' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Your PIN has changed. Use it at the till from now on.',
    );
  },
};

export const Unlinked: Story = {
  name: 'Notice: card unlinked',
  args: { ...member, notice: 'unlinked' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Card unlinked.');
  },
};

export const NoCard: Story = {
  name: 'Notice: no card linked',
  args: { ...member, notice: 'noCard' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('No card is linked to your account.');
  },
};

export const PasswordChanged: Story = {
  name: 'Notice: password changed',
  args: { ...local, passwordChanged: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Your password has changed.');
  },
};

export const EmailChanged: Story = {
  name: 'Notice: email changed',
  args: { ...local, emailChangedTo: 'new@sudosos.test' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Your email has changed. Sign in with new@sudosos.test from now on.',
    );
  },
};

export const Dutch: Story = {
  name: 'Local account in Dutch',
  args: local,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('button', { name: 'Pincode wijzigen' })).toBeVisible();
      await expect(canvas.getByRole('button', { name: 'Wachtwoord wijzigen' })).toBeVisible();
      await expect(canvas.getByRole('button', { name: 'E-mailadres wijzigen' })).toBeVisible();
      await expect(canvas.getByRole('button', { name: 'Pas ontkoppelen' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const NoCardInDutch: Story = {
  name: 'Notice: no card linked, in Dutch',
  args: { ...member, notice: 'noCard' },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      await expect(await within(canvasElement).findByRole('status')).toHaveTextContent(
        'Er is geen pas aan je account gekoppeld.',
      );
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
