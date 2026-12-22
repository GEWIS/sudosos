import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import { accessControlStoryI18n } from '../story-kit';
import { PersonChangeAlert } from './PersonChangeAlert';

const meta: Meta<typeof PersonChangeAlert> = {
  title: 'Backoffice/AccessControl/PersonChangeAlert',
  component: PersonChangeAlert,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <div className="max-w-lg p-6">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  beforeEach: async () => {
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof PersonChangeAlert>;

export const NoError: Story = {
  args: { error: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('alert')).toBeNull();
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

export const Failed: Story = {
  args: { error: 'failed' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
  },
};

export const Escalation: Story = {
  args: { error: 'escalation' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'You can only give permissions you have yourself.',
    );
  },
};

export const ManagementLockout: Story = {
  args: { error: 'management-lockout' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'This would leave nobody able to manage roles. Give another role this permission first.',
    );
  },
};

export const ChangedConcurrently: Story = {
  args: { error: 'changed-concurrently' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Someone else changed this role. The page now shows the current state.',
    );
  },
};
