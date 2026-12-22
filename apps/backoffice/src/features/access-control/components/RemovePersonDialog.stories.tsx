import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { accessControlStoryI18n } from '../story-kit';
import { RemovePersonDialog } from './RemovePersonDialog';

const onConfirm = fn();
const onCancel = fn();

const meta: Meta<typeof RemovePersonDialog> = {
  title: 'Backoffice/AccessControl/RemovePersonDialog',
  component: RemovePersonDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    personName: 'Anna de Vries',
    lockout: null,
    roleName: 'Treasurer',
    pending: false,
    error: null,
    onConfirm,
    onCancel,
  },
  beforeEach: async () => {
    onConfirm.mockClear();
    onCancel.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RemovePersonDialog>;

async function dialogOf(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', {
    name: 'Remove person',
  });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  return dialog;
}

export const Confirm: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      'Remove Treasurer from Anna de Vries? They lose it within 30 minutes.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

export const Closed: Story = {
  args: { personName: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement.ownerDocument.body).queryByRole('dialog')).toBeNull();
  },
};

export const SelfLockout: Story = {
  args: {
    personName: 'Bea Admin',
    roleName: 'Admins',
    lockout: {
      what: [
        { entity: 'Role', action: 'update', relation: 'all', attributes: ['*'] },
        { entity: 'Roles', action: 'create', relation: 'all', attributes: ['*'] },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      'This removes your own access to 2 permissions of Admins right away. You may not be able to undo it. Continue?',
    );
    await expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove my access' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const submit = within(dialog).getByRole('button', { name: 'Remove' });
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(submit, { pointerEventsCheck: 0 });
    await expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await expect(onCancel).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { error: 'failed' },
  play: async ({ canvasElement }) => {
    await expect(within(await dialogOf(canvasElement)).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
  },
};

export const ChangedConcurrently: Story = {
  args: { error: 'changed-concurrently' },
  play: async ({ canvasElement }) => {
    await expect(
      within(await dialogOf(canvasElement)).getByText(
        'Someone else changed this role. The page now shows the current state.',
      ),
    ).toBeVisible();
  },
};

export const ManagementLockout: Story = {
  args: { error: 'management-lockout' },
  play: async ({ canvasElement }) => {
    await expect(within(await dialogOf(canvasElement)).getByRole('alert')).toHaveTextContent(
      'This would leave nobody able to manage roles. Give another role this permission first.',
    );
  },
};
