import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { accessControlStoryI18n } from '../story-kit';
import { DeleteRoleDialog } from './DeleteRoleDialog';

const onConfirm = fn();
const onOpenChange = fn();

const meta: Meta<typeof DeleteRoleDialog> = {
  title: 'Backoffice/AccessControl/DeleteRoleDialog',
  component: DeleteRoleDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange,
    roleName: 'Treasury',
    peopleCount: 3,
    permissionCount: 2,
    cashierPointsOfSale: [],
    lockout: null,
    pending: false,
    error: null,
    onConfirm,
  },
  beforeEach: async () => {
    onConfirm.mockClear();
    onOpenChange.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof DeleteRoleDialog>;

async function dialogOf(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', {
    name: 'Delete Treasury?',
  });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  return dialog;
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      '3 people given this role directly lose it right away, along with its 2 permissions. Deleted accounts that held it lose it too. This cannot be undone.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete role' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

export const OnePersonOnePermission: Story = {
  args: { peopleCount: 1, permissionCount: 1 },
  play: async ({ canvasElement }) => {
    await expect(await dialogOf(canvasElement)).toHaveAccessibleDescription(
      '1 person given this role directly loses it right away, along with its 1 permission. Deleted accounts that held it lose it too. This cannot be undone.',
    );
  },
};

export const CashierRole: Story = {
  args: { cashierPointsOfSale: ['BAC bar', 'Gewis kiosk'] },
  play: async ({ canvasElement }) => {
    await expect(await dialogOf(canvasElement)).toHaveAccessibleDescription(
      '3 people given this role directly lose it right away, along with its 2 permissions. Deleted accounts that held it lose it too. BAC bar and Gewis kiosk stop using it as a cashier role. This cannot be undone.',
    );
  },
};

export const PeopleCountUnknown: Story = {
  args: { peopleCount: null },
  play: async ({ canvasElement }) => {
    await expect(await dialogOf(canvasElement)).toHaveAccessibleDescription(
      'Everyone given this role directly loses it right away, along with its 2 permissions. Deleted accounts that held it lose it too. This cannot be undone.',
    );
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const submit = within(dialog).getByRole('button', { name: 'Delete role' });
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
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
    peopleCount: 1,
    permissionCount: 2,
    lockout: {
      what: [
        { entity: 'Role', action: 'update', relation: 'all', attributes: ['*'] },
        { entity: 'Permission', action: 'delete', relation: 'all', attributes: ['*'] },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      '1 person given this role directly loses it right away, along with its 2 permissions. Deleted accounts that held it lose it too. This cannot be undone. This removes your own access to 2 permissions of Treasury right away. You may not be able to undo it. Continue?',
    );
    await expect(within(dialog).queryByRole('button', { name: 'Delete role' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove my access' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};
