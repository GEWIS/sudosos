import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ReopenAccountDialog } from './ReopenAccountDialog';

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

const meta: Meta<typeof ReopenAccountDialog> = {
  title: 'Backoffice/Users/ReopenAccountDialog',
  component: ReopenAccountDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    open: true,
    user: {
      id: 42,
      firstName: 'Ada',
      lastName: 'Lovelace',
      type: 'MEMBER',
      memberId: 7702,
      active: false,
      deleted: true,
      canGoIntoDebt: false,
    },
    pending: false,
    problem: null,
    onOpenChange: fn(),
    onConfirm: fn(),
  },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof ReopenAccountDialog>;

export const Member: Story = {
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog', { name: 'Reopen Ada Lovelace?' });
    await expect(within(dialog).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reopen account' }));
    await expect(args.onConfirm).toHaveBeenCalledOnce();
  },
};

export const Dutch: Story = {
  beforeEach: async () => {
    await i18n.changeLanguage('nl');
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByRole('dialog', { name: 'Ada Lovelace heropenen?' }),
    ).toBeInTheDocument();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole('button', { name: 'Reopening...' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  },
};

export const EmailInUse: Story = {
  args: { problem: 'emailInUse' },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole('alert')).toHaveTextContent(
      'Another local account now uses this email address.',
    );
    await expect(body.getByRole('button', { name: 'Reopen account' })).toBeEnabled();
  },
};

export const AlreadyOpen: Story = {
  args: { problem: 'notDeleted' },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole('alert')).toHaveTextContent('This account is already open.');
    await expect(body.getByRole('button', { name: 'Reopen account' })).toBeDisabled();
  },
};
