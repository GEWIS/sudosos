import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { accessControlStoryI18n } from '../story-kit';
import { RemovePermissionDialog } from './RemovePermissionDialog';

const onConfirm = fn();
const onCancel = fn();

const meta: Meta<typeof RemovePermissionDialog> = {
  title: 'Backoffice/AccessControl/RemovePermissionDialog',
  component: RemovePermissionDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    permission: { entity: 'Invoice', action: 'get', relation: 'all' },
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
type Story = StoryObj<typeof RemovePermissionDialog>;

async function dialogOf(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', {
    name: 'Remove permission',
  });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  return dialog;
}

export const Confirm: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      "Remove Get · Everyone's · Invoice from Treasurer? Everyone with this role loses it right away.",
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

export const UnknownScope: Story = {
  args: { permission: { entity: 'PayoutRequest', action: 'review', relation: 'external' } },
  play: async ({ canvasElement }) => {
    await expect(await dialogOf(canvasElement)).toHaveAccessibleDescription(
      'Remove review · external · PayoutRequest from Treasurer? Everyone with this role loses it right away.',
    );
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const submit = within(await dialogOf(canvasElement)).getByRole('button', { name: 'Remove' });
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(submit, { pointerEventsCheck: 0 });
    await expect(onConfirm).not.toHaveBeenCalled();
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

export const SelfLockout: Story = {
  args: {
    permission: { entity: 'Permission', action: 'delete', relation: 'all' },
    lockout: {
      what: [{ entity: 'Permission', action: 'delete', relation: 'all', attributes: ['*'] }],
    },
    roleName: 'Permission keepers',
  },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      "This removes your own access to Delete · Everyone's · Permission right away. You may not be able to undo it. Continue?",
    );
    await expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove my access' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};
