import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { accessControlStoryI18n, AccessControlStoryFrame, ALL_ROLES } from '../story-kit';
import { RolesListContent, type RolesListContentProps } from './RolesListView';

const onQueryChange = fn();
const onOpenCreate = fn();
const onSelectRole = fn();
const onRetry = fn();

function LoadingThenLoaded(props: RolesListContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded((value) => !value)}
        type="button"
      >
        Toggle loaded state
      </button>
      <RolesListContent
        {...props}
        roles={loaded ? ALL_ROLES : []}
        state={loaded ? 'loaded' : 'loading'}
      />
    </div>
  );
}

function FilterableList(props: RolesListContentProps) {
  const [query, setQuery] = useState(props.query);
  return <RolesListContent {...props} onQueryChange={setQuery} query={query} />;
}

const meta: Meta<typeof RolesListContent> = {
  title: 'Backoffice/AccessControl/RolesList',
  component: RolesListContent,
  decorators: [
    (Story) => (
      <AccessControlStoryFrame>
        <div className="flex flex-col lg:h-[calc(100dvh-3rem)] lg:min-h-[42rem]">
          <Story />
        </div>
      </AccessControlStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    roles: ALL_ROLES,
    query: '',
    canCreate: true,
    onQueryChange,
    onOpenCreate,
    onSelectRole,
    onRetry,
  },
  beforeEach: async () => {
    onQueryChange.mockClear();
    onOpenCreate.mockClear();
    onSelectRole.mockClear();
    onRetry.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RolesListContent>;

export const Loading: Story = {
  args: { state: 'loading', roles: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Access control', level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByLabelText('Filter roles')).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Kind' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading roles');
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const names = canvas
      .getAllByRole('link')
      .map((link) => link.textContent)
      .filter((name) => name !== '');
    await expect(names).toEqual([
      'Authorized Buyer',
      'Bar committee',
      'Buyer',
      'Invoice',
      'Local User',
      'Point of Sale',
      'Seller',
      'Super admin',
      'Treasurer',
      'User',
    ]);
    await userEvent.click(canvas.getByRole('button', { name: 'New role' }));
    await expect(onOpenCreate).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('link', { name: 'Treasurer' }));
    await expect(onSelectRole).toHaveBeenCalledWith(22);
  },
};

export const FilteredIgnoringCase: Story = {
  render: (args) => <FilterableList {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Filter roles'), 'BUYER');
    await expect(canvas.getByRole('link', { name: 'Buyer' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Authorized Buyer' })).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'Seller' })).toBeNull();
  },
};

export const EmptyFilter: Story = {
  args: { query: 'treasury' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Filter roles')).toHaveValue('treasury');
    await expect(canvas.getByText('No roles match this filter.')).toBeVisible();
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

export const WithoutCreateGrant: Story = {
  args: { canCreate: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', { name: 'New role' }),
    ).toBeNull();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <LoadingThenLoaded {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('roles-loading-table')).toBeVisible();

    const measure = () => ({
      heading: canvas
        .getByRole('heading', { name: 'Access control', level: 1 })
        .getBoundingClientRect(),
      filter: canvas.getByTestId('roles-filter-card').getBoundingClientRect(),
      table: canvas.getByTestId('roles-table-card').getBoundingClientRect(),
    });
    const before = measure();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'Seller' })).toBeVisible();

    const after = measure();
    for (const key of ['heading', 'filter', 'table'] as const) {
      await expect(after[key].left).toBeCloseTo(before[key].left, 0);
      await expect(after[key].top).toBeCloseTo(before[key].top, 0);
      await expect(after[key].width).toBeCloseTo(before[key].width, 0);
      await expect(after[key].height).toBeCloseTo(before[key].height, 0);
    }
  },
};
