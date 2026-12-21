import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { accessControlStoryI18n, ALL_ROLES } from '../story-kit';
import { CreateRoleDialog } from './CreateRoleDialog';

const onSubmit = fn();
const onOpenChange = fn();

const meta: Meta<typeof CreateRoleDialog> = {
  title: 'Backoffice/AccessControl/CreateRoleDialog',
  component: CreateRoleDialog,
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
type Story = StoryObj<typeof CreateRoleDialog>;

async function parts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'New role' });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  const scope = within(dialog);
  return {
    dialog,
    name: scope.getByLabelText('Name'),
    submit: scope.getByRole('button', { name: 'Create role' }),
  };
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, name, submit } = await parts(canvasElement);
    await expect(
      within(dialog).getByText(
        'If an AD group with exactly this name is synced, the sync decides who has this role from then on.',
      ),
    ).toBeVisible();
    await userEvent.type(name, '  Board  ');
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledWith('Board');
  },
};

export const EmptyName: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, submit } = await parts(canvasElement);
    await userEvent.click(submit);
    await expect(await within(dialog).findByText('Enter a name.')).toBeVisible();
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const DuplicateName: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, name, submit } = await parts(canvasElement);
    await userEvent.type(name, 'treasurer');
    await userEvent.click(submit);
    await expect(
      await within(dialog).findByText('A role with this name already exists.'),
    ).toBeVisible();
    await expect(name).toHaveValue('treasurer');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const TakenOnServer: Story = {
  args: { error: 'name-taken' },
  play: async ({ canvasElement }) => {
    const { dialog } = await parts(canvasElement);
    await expect(within(dialog).getByText('A role with this name already exists.')).toBeVisible();
  },
};

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const { name, submit } = await parts(canvasElement);
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(name).toHaveAttribute('readonly');
    await userEvent.type(name, '{Enter}');
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { error: 'failed' },
  play: async ({ canvasElement }) => {
    const { dialog, name, submit } = await parts(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await userEvent.type(name, 'Board');
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledWith('Board');
    await expect(name).toHaveValue('Board');
  },
};
