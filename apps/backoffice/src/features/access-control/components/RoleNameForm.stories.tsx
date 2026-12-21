import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import { accessControlStoryI18n, ALL_ROLES } from '../story-kit';
import { RoleNameForm } from './RoleNameForm';

const onSubmit = fn();
const onCancel = fn();

const meta: Meta<typeof RoleNameForm> = {
  title: 'Backoffice/AccessControl/RoleNameForm',
  component: RoleNameForm,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <div className="max-w-md p-6">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: {
    initialName: '',
    existingRoles: ALL_ROLES,
    requireChange: false,
    pending: false,
    error: null,
    label: 'Name',
    submitLabel: 'Create role',
    notice: null,
    onSubmit,
    onCancel,
  },
  beforeEach: async () => {
    onSubmit.mockClear();
    onCancel.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RoleNameForm>;

export const TooLong: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Name'));
    await userEvent.paste('a'.repeat(256));
    await userEvent.click(canvas.getByRole('button', { name: 'Create role' }));
    await expect(await canvas.findByText('Use at most 255 characters.')).toBeVisible();
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const CancelKeepsNothing: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};
