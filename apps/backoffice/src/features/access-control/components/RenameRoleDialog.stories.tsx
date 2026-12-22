import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { accessControlStoryI18n, ALL_ROLES } from '../story-kit';
import { RenameRoleDialog } from './RenameRoleDialog';

const onSubmit = fn();
const onOpenChange = fn();

const meta: Meta<typeof RenameRoleDialog> = {
  title: 'Backoffice/AccessControl/RenameRoleDialog',
  component: RenameRoleDialog,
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
    role: { id: 22, name: 'Treasurer' },
    existingRoles: ALL_ROLES,
    pending: false,
    error: null,
    onSubmit,
  },
  beforeEach: async () => {
    onSubmit.mockClear();
    onOpenChange.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RenameRoleDialog>;

async function parts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', {
    name: 'Rename role',
  });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  const scope = within(dialog);
  return {
    dialog,
    name: scope.getByLabelText('Name'),
    submit: scope.getByRole('button', { name: 'Rename' }),
  };
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, name, submit } = await parts(canvasElement);
    await expect(name).toHaveValue('Treasurer');
    await expect(submit).toBeDisabled();
    await expect(
      within(dialog).getByText('If this role follows an AD group, renaming it stops that.'),
    ).toBeVisible();
    await userEvent.clear(name);
    await userEvent.type(name, 'Treasury');
    await expect(submit).toBeEnabled();
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledWith('Treasury');
  },
};

export const OnlyCaseChanged: Story = {
  play: async ({ canvasElement }) => {
    const { name, submit } = await parts(canvasElement);
    await userEvent.clear(name);
    await userEvent.type(name, 'TREASURER');
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledWith('TREASURER');
  },
};

export const DuplicateName: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, name, submit } = await parts(canvasElement);
    await userEvent.clear(name);
    await userEvent.type(name, 'super ADMIN');
    await userEvent.click(submit);
    await expect(
      await within(dialog).findByText('A role with this name already exists.'),
    ).toBeVisible();
    await expect(name).toHaveValue('super ADMIN');
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const { submit, name } = await parts(canvasElement);
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await expect(name).toHaveAttribute('readonly');
  },
};

export const Failed: Story = {
  args: { error: 'failed' },
  play: async ({ canvasElement }) => {
    const { dialog } = await parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
  },
};

export const ChangedConcurrently: Story = {
  args: { error: 'changed-concurrently' },
  play: async ({ canvasElement }) => {
    const { dialog } = await parts(canvasElement);
    await expect(
      within(dialog).getByText(
        'Someone else changed this role. The page now shows the current state.',
      ),
    ).toBeVisible();
  },
};
