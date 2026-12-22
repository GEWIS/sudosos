import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import { accessControlStoryI18n } from '../story-kit';
import { RoleKindBadge } from './RoleKindBadge';

const meta: Meta<typeof RoleKindBadge> = {
  title: 'Backoffice/AccessControl/RoleKindBadge',
  component: RoleKindBadge,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  beforeEach: async () => {
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RoleKindBadge>;

export const System: Story = {
  args: { systemDefault: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('System')).toBeVisible();
  },
};

export const Custom: Story = {
  args: { systemDefault: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Custom')).toBeVisible();
  },
};
