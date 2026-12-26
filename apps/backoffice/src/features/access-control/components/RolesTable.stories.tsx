import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { filterRoles } from '../hooks/search.pure';
import { accessControlStoryI18n, AccessControlStoryFrame, ALL_ROLES } from '../story-kit';
import { RolesTable } from './RolesTable';

const onSelectRole = fn();
const onClearQuery = fn();
const onRetry = fn();

const meta: Meta<typeof RolesTable> = {
  title: 'Backoffice/AccessControl/RolesTable',
  component: RolesTable,
  decorators: [
    (Story) => (
      <AccessControlStoryFrame>
        <Story />
      </AccessControlStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    roles: filterRoles(ALL_ROLES, ''),
    query: '',
    onSelectRole,
    onClearQuery,
    onRetry,
  },
  beforeEach: async () => {
    onSelectRole.mockClear();
    onClearQuery.mockClear();
    onRetry.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RolesTable>;

export const Loading: Story = {
  args: { state: 'loading', roles: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('columnheader', { name: 'Kind' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading...');
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const seller = canvas.getByRole('row', { name: /Seller/ });
    await expect(within(seller).getByText('System')).toBeVisible();
    const bar = canvas.getByRole('row', { name: /Bar committee/ });
    await expect(within(bar).getByText('Custom')).toBeVisible();
    await userEvent.click(within(bar).getByText('Custom'));
    await expect(onSelectRole).toHaveBeenCalledWith(21);
  },
};

export const EmptyFilter: Story = {
  args: { query: 'treasury', roles: filterRoles(ALL_ROLES, 'treasury') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No roles match this filter.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Clear filters' }));
    await expect(onClearQuery).toHaveBeenCalledTimes(1);
  },
};

export const Failed: Story = {
  args: { state: 'error', roles: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('The roles could not be loaded.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};
