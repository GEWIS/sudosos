import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  accessControlStoryI18n,
  AccessControlStoryFrame,
  EMPTY_CUSTOM_ROLE,
  POINT_OF_SALE_ROLE,
  TREASURER_ROLE,
} from '../story-kit';
import { RolePermissionsSkeleton, RolePermissionsTab } from './RolePermissionsTab';

const onRemove = fn();

const meta: Meta<typeof RolePermissionsTab> = {
  title: 'Backoffice/AccessControl/RolePermissionsTab',
  component: RolePermissionsTab,
  decorators: [
    (Story) => (
      <AccessControlStoryFrame>
        <Story />
      </AccessControlStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: { role: TREASURER_ROLE, canRemove: true, onRemove },
  beforeEach: async () => {
    onRemove.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RolePermissionsTab>;

export const SystemRole: Story = {
  args: { role: POINT_OF_SALE_ROLE, canRemove: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('User', { selector: 'th' })).toBeVisible();
    await expect(canvas.getByText('Authenticate')).toBeVisible();
    await expect(canvas.getByText('pointOfSale')).toBeVisible();
    await expect(canvas.getByText('id, firstName, lastName, nickname')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const CustomRoleWithPermissions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Invoice', { selector: 'th' })).toBeVisible();
    await expect(canvas.getByText('amount, fine')).toBeVisible();
    await expect(canvas.getByText('review')).toBeVisible();
    await expect(canvas.getByText('external')).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: "Remove Create · Everyone's · Invoice" }),
    );
    await expect(onRemove).toHaveBeenCalledWith({
      entity: 'Invoice',
      action: 'create',
      relation: 'all',
      attributes: ['*'],
    });
  },
};

export const CustomRoleWithoutRemoveGrant: Story = {
  args: { canRemove: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const EmptyCustomRole: Story = {
  args: { role: EMPTY_CUSTOM_ROLE },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('This role has no permissions.')).toBeVisible();
  },
};

export const Loading: Story = {
  render: () => <RolePermissionsSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('columnheader', { name: 'Fields' }),
    ).toBeVisible();
  },
};
