import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RolePeopleSkeleton } from '../components/RolePeopleTab';
import {
  accessControlStoryI18n,
  AccessControlStoryFrame,
  EMPTY_CUSTOM_ROLE,
  LDAP_ROLE,
  POINT_OF_SALE_ROLE,
  TREASURER_ROLE,
} from '../story-kit';
import { RoleDetailFrame, type RoleDetailFrameProps } from './RoleDetailView';

const onRetry = fn();
const onOpenRename = fn();
const onOpenDelete = fn();
const onAddPermission = fn();
const onRemovePermission = fn();
const onTabChange = fn();

function LoadingThenLoaded(props: RoleDetailFrameProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded((value) => !value)}
        type="button"
      >
        Toggle loaded state
      </button>
      <RoleDetailFrame
        {...props}
        role={loaded ? props.role : undefined}
        state={loaded ? 'ready' : 'loading'}
      />
    </div>
  );
}

const meta: Meta<typeof RoleDetailFrame> = {
  title: 'Backoffice/AccessControl/RoleDetail',
  component: RoleDetailFrame,
  decorators: [
    (Story) => (
      <AccessControlStoryFrame initialPath="/access-control/roles/22">
        <Story />
      </AccessControlStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'ready',
    role: TREASURER_ROLE,
    canRename: true,
    canDelete: true,
    canAddPermission: true,
    canRemovePermission: true,
    onRetry,
    onOpenRename,
    onOpenDelete,
    onAddPermission,
    onRemovePermission,
    onTabChange,
  },
  beforeEach: async () => {
    for (const handler of [
      onRetry,
      onOpenRename,
      onOpenDelete,
      onAddPermission,
      onRemovePermission,
      onTabChange,
    ]) {
      handler.mockClear();
    }
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RoleDetailFrame>;

export const SystemRole: Story = {
  args: { role: POINT_OF_SALE_ROLE, canRename: false, canDelete: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Point of Sale', level: 1 })).toBeVisible();
    await expect(canvas.getByText('System')).toBeVisible();
    await expect(
      canvas.getByText(
        'System roles come from SudoSOS itself; their permissions cannot be changed here.',
      ),
    ).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'Permissions' })).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'People' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Add permission' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Rename' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Delete' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const CustomRoleWithPermissions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Access control' })).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'Treasurer', level: 1 })).toBeVisible();
    await expect(canvas.getByText('Custom')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Rename' }));
    await expect(onOpenRename).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Delete' }));
    await expect(onOpenDelete).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: "Remove Get · Everyone's · Invoice" }));
    await expect(onRemovePermission).toHaveBeenCalledWith(
      expect.objectContaining({ entity: 'Invoice', action: 'get', relation: 'all' }),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Add permission' }));
    await expect(onAddPermission).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('tab', { name: 'People' }));
    await expect(onTabChange).toHaveBeenCalledWith('people');
  },
};

export const CustomRoleWithoutGrants: Story = {
  args: {
    canRename: false,
    canDelete: false,
    canAddPermission: false,
    canRemovePermission: false,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Rename' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const EmptyCustomRole: Story = {
  args: { role: EMPTY_CUSTOM_ROLE },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('This role has no permissions.'),
    ).toBeVisible();
  },
};

export const CashierRole: Story = {
  args: { cashierPointsOfSale: ['BAC bar', 'Gewis kiosk'] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Used as a cashier role at: BAC bar and Gewis kiosk.'),
    ).toBeVisible();
  },
};

export const LdapManagedRole: Story = {
  args: { role: LDAP_ROLE },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('note')).toHaveTextContent(
      `The AD group ${LDAP_ROLE.ldapGroup} decides who has this role. The sync replaces changes made here every 15 minutes.`,
    );
  },
};

export const LoadingPeople: Story = {
  args: { state: 'loading', role: undefined, activeTab: 'people', people: <RolePeopleSkeleton /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('columnheader', { name: 'Member number' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading people');
  },
};

export const AfterPermissionChange: Story = {
  args: { status: { kind: 'permission-changed' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Done. SudoSOS applies this right away to everyone with this role.',
    );
  },
};

export const Loading: Story = {
  args: { state: 'loading', role: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Access control' })).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'Permissions' })).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Scope' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading roles');
  },
};

export const Failed: Story = {
  args: { state: 'failed', role: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('The roles could not be loaded.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const NoAccess: Story = {
  args: { state: 'not-found', role: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Back to Overview' })).toBeVisible();
    await expect(canvas.queryByRole('tab', { name: 'Permissions' })).toBeNull();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <LoadingThenLoaded {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('role-detail-skeleton')).toBeVisible();

    const measure = () => ({
      header: canvas.getByTestId('role-detail-header').getBoundingClientRect(),
      tabs: canvas.getByRole('tablist').getBoundingClientRect(),
      card: canvas.getByTestId('role-permissions-card').getBoundingClientRect(),
      row: canvasElement.querySelector('tbody tr:nth-child(2)')!.getBoundingClientRect(),
    });
    const before = measure();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('heading', { name: 'Treasurer' })).toBeVisible();

    const after = measure();
    for (const key of ['header', 'tabs'] as const) {
      await expect(after[key].left).toBeCloseTo(before[key].left, 0);
      await expect(after[key].top).toBeCloseTo(before[key].top, 0);
      await expect(after[key].width).toBeCloseTo(before[key].width, 0);
      await expect(after[key].height).toBeCloseTo(before[key].height, 0);
    }
    await expect(after.row.height).toBeCloseTo(before.row.height, 0);
    await expect(after.card.left).toBeCloseTo(before.card.left, 0);
    await expect(after.card.top).toBeCloseTo(before.card.top, 0);
    await expect(after.card.width).toBeCloseTo(before.card.width, 0);
  },
};
