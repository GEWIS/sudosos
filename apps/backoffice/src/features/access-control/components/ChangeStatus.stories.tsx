import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import { accessControlStoryI18n } from '../story-kit';
import { ChangeStatus } from './ChangeStatus';

const meta: Meta<typeof ChangeStatus> = {
  title: 'Backoffice/AccessControl/ChangeStatus',
  component: ChangeStatus,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <div className="max-w-3xl p-6">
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
type Story = StoryObj<typeof ChangeStatus>;

export const NoChangeYet: Story = {
  args: { status: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeEmptyDOMElement();
  },
};

export const PermissionChanged: Story = {
  args: { status: { kind: 'permission-changed' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Done. SudoSOS applies this right away to everyone with this role.',
    );
  },
};

export const PersonAssigned: Story = {
  args: { status: { kind: 'assigned', name: 'Anna de Vries', usedByCashiers: false } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /^Anna de Vries gets this role within 30 minutes, or right away when they reload SudoSOS\.$/,
    );
  },
};

export const PersonAssignedToCashierRole: Story = {
  args: { status: { kind: 'assigned', name: 'Anna de Vries', usedByCashiers: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Anna de Vries gets this role within 30 minutes, or right away when they reload SudoSOS. Till access changes right away.',
    );
  },
};

export const PersonRemoved: Story = {
  args: { status: { kind: 'person-removed', name: 'Anna de Vries', usedByCashiers: false } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /^Anna de Vries loses this role within 30 minutes\. To take access away right now, remove the permission from the role instead\.$/,
    );
  },
};

export const PersonRemovedFromCashierRole: Story = {
  args: { status: { kind: 'person-removed', name: 'Anna de Vries', usedByCashiers: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Anna de Vries loses this role within 30 minutes. To take access away right now, remove the permission from the role instead. Till access changes right away.',
    );
  },
};
