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

const onAdd = fn();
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
  args: { role: TREASURER_ROLE, canAdd: true, canRemove: true, onAdd, onRemove },
  beforeEach: async () => {
    onAdd.mockClear();
    onRemove.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RolePermissionsTab>;

export const SystemRole: Story = {
  args: { role: POINT_OF_SALE_ROLE, canAdd: false, canRemove: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('User', { selector: 'th' })).toBeVisible();
    await expect(canvas.getByText('Authenticate')).toBeVisible();
    await expect(canvas.getByText('pointOfSale')).toBeVisible();
    await expect(canvas.getByText('id, firstName, lastName, nickname')).toBeVisible();
    await expect(canvas.queryByRole('button')).toBeNull();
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

export const AddPermission: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Add permission' }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
  },
};

export const CustomRoleWithoutAddGrant: Story = {
  args: { canAdd: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Add permission' })).toBeNull();
    await expect(
      canvas.getByRole('button', { name: "Remove Get · Everyone's · Invoice" }),
    ).toBeVisible();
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
    const canvas = within(canvasElement);
    await expect(canvas.getByText('This role has no permissions.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Add permission' }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
  },
};

export const EmptyCustomRoleWithoutAddGrant: Story = {
  args: { role: EMPTY_CUSTOM_ROLE, canAdd: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('This role has no permissions.')).toBeVisible();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const LoadingAndLoadedStartAlike: Story = {
  render: (args) => (
    <div className="grid grid-cols-2 items-start gap-4">
      <RolePermissionsSkeleton />
      <RolePermissionsTab {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const [loading, loaded] = within(canvasElement).getAllByRole('table');
    await expect(loaded!.getBoundingClientRect().top).toBeCloseTo(
      loading!.getBoundingClientRect().top,
      0,
    );
    const loadingRow = loading!.querySelector('tbody tr:nth-child(2)')!.getBoundingClientRect();
    const loadedRow = loaded!.querySelector('tbody tr:nth-child(2)')!.getBoundingClientRect();
    await expect(loadedRow.height).toBeCloseTo(loadingRow.height, 0);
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
