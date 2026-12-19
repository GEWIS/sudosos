import type { UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  UsersDirectoryContent,
  type UsersDirectoryContentProps,
} from '../components/UsersDirectoryContent';
import { parseUsersSearch } from '../hooks/users.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

const SAMPLE_USERS: readonly UserResponse[] = [
  {
    id: 1,
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@gewis.nl',
    type: 'MEMBER',
    memberId: 7701,
    active: true,
    deleted: false,
    ofAge: true,
    canGoIntoDebt: false,
    acceptedToS: 'ACCEPTED',
  },
  {
    id: 2,
    firstName: 'Bram',
    lastName: 'Bakker',
    nickname: 'B',
    email: 'bram@sudosos.nl',
    type: 'LOCAL_USER',
    active: true,
    deleted: false,
    ofAge: true,
    canGoIntoDebt: true,
    acceptedToS: 'NOT_ACCEPTED',
    expiryDate: '2027-06-15T00:00:00.000Z',
  },
  {
    id: 3,
    firstName: 'Clara',
    lastName: 'de Vries',
    email: 'clara@sudosos.nl',
    type: 'LOCAL_ADMIN',
    active: false,
    deleted: false,
    ofAge: true,
    canGoIntoDebt: false,
    acceptedToS: 'ACCEPTED',
    expiryDate: '2027-09-01T00:00:00.000Z',
  },
  {
    id: 4,
    firstName: 'BAC',
    lastName: '',
    email: '',
    type: 'ORGAN',
    active: true,
    deleted: false,
    ofAge: false,
    canGoIntoDebt: false,
    acceptedToS: 'NOT_REQUIRED',
  },
  {
    id: 5,
    firstName: 'GEWIS',
    lastName: 'Invoice',
    email: 'billing@gewis.nl',
    type: 'INVOICE',
    active: true,
    deleted: false,
    ofAge: false,
    canGoIntoDebt: true,
    acceptedToS: 'NOT_REQUIRED',
  },
  {
    id: 6,
    firstName: 'SyncBot',
    lastName: '',
    email: '',
    type: 'INTEGRATION',
    active: true,
    deleted: false,
    ofAge: false,
    canGoIntoDebt: false,
    acceptedToS: 'NOT_REQUIRED',
  },
  {
    id: 7,
    firstName: 'Old',
    lastName: 'Voucher',
    email: '',
    type: 'VOUCHER',
    active: false,
    deleted: false,
    ofAge: false,
    canGoIntoDebt: false,
    acceptedToS: 'NOT_REQUIRED',
  },
  {
    id: 8,
    firstName: 'Mila',
    lastName: 'Visser',
    email: 'mila@gewis.nl',
    type: 'MEMBER',
    memberId: 7708,
    active: true,
    deleted: false,
    ofAge: true,
    canGoIntoDebt: false,
    acceptedToS: 'ACCEPTED',
    expiryDate: '2027-01-01T00:00:00.000Z',
  },
];

const DELETED_USERS: readonly UserResponse[] = [
  {
    id: 91,
    firstName: 'Archived',
    lastName: 'Member',
    email: 'archived@sudosos.nl',
    type: 'LOCAL_USER',
    active: false,
    deleted: true,
    ofAge: true,
    canGoIntoDebt: false,
    acceptedToS: 'ACCEPTED',
  },
];

const onSearchChange = fn();
const onClearFilters = fn();
const onRetry = fn();
const onOpenCreate = fn();
const onSelectUser = fn();

function RoutedStory({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    const users = createRoute({
      getParentRoute: () => root,
      path: '/users',
      component: () => children,
    });
    const detail = createRoute({
      getParentRoute: () => root,
      path: '/users/$userId',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([home, users, detail]),
      history: createMemoryHistory({ initialEntries: ['/users'] }),
    });
  });

  return (
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
}

function StabilitySwapHarness(props: UsersDirectoryContentProps) {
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
      <UsersDirectoryContent
        {...props}
        state={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? SAMPLE_USERS.length : 0}
        users={loaded ? SAMPLE_USERS : []}
      />
    </div>
  );
}

const defaultArgs: UsersDirectoryContentProps = {
  state: 'loaded',
  users: SAMPLE_USERS,
  totalCount: 42,
  search: parseUsersSearch({}),
  canCreate: true,
  canList: true,
  canSeeEmail: true,
  onSearchChange,
  onClearFilters,
  onRetry,
  onOpenCreate,
  onSelectUser,
};

const meta: Meta<typeof UsersDirectoryContent> = {
  title: 'Backoffice/Users/UsersDirectory',
  component: UsersDirectoryContent,
  decorators: [
    (Story) => (
      <RoutedStory>
        <div className="mx-auto max-w-[90rem] p-6">
          <Story />
        </div>
      </RoutedStory>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onSearchChange.mockClear();
    onClearFilters.mockClear();
    onRetry.mockClear();
    onOpenCreate.mockClear();
    onSelectUser.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof UsersDirectoryContent>;

export const Loading: Story = {
  args: { state: 'loading', users: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Users', level: 1 })).toBeInTheDocument();
    await expect(canvas.getByTestId('users-loading-table')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { state: 'loaded', users: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No accounts match the current filters.')).toBeInTheDocument();
  },
};

export const Failed: Story = {
  args: { state: 'error', users: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load accounts');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Ada Lovelace' })).toBeInTheDocument();
    await expect(canvas.getByRole('link', { name: 'Bram "B" Bakker' })).toBeInTheDocument();
    await expect(canvas.getByText('m7701')).toBeInTheDocument();
    await expect(canvas.getByText('ToS pending')).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'New account' })).toBeInTheDocument();
  },
};

export const DeletedArchive: Story = {
  args: {
    state: 'loaded',
    users: DELETED_USERS,
    totalCount: 1,
    search: parseUsersSearch({ deleted: 'true' }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/read-only archive rows/i)).toBeInTheDocument();
    await expect(canvas.getByText('Archived Member')).toBeInTheDocument();
    await expect(canvas.queryByRole('link', { name: 'Archived Member' })).toBeNull();
  },
};

export const WithoutEmail: Story = {
  args: { canSeeEmail: false, canCreate: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('columnheader', { name: 'Email' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'New account' })).toBeNull();
  },
};

export const CreateOnly: Story = {
  args: { canList: false, canCreate: true, users: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('users-create-only-card')).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'New account' })).toBeInTheDocument();
    await expect(canvas.queryByTestId('users-directory-card')).toBeNull();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('users-loading-table')).toBeVisible();

    const headingBefore = canvas.getByRole('heading', { name: 'Users', level: 1 }).getBoundingClientRect();
    const filtersBefore = canvas.getByTestId('users-filters-card').getBoundingClientRect();
    const cardBefore = canvas.getByTestId('users-directory-card').getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'Ada Lovelace' })).toBeVisible();

    const headingAfter = canvas.getByRole('heading', { name: 'Users', level: 1 }).getBoundingClientRect();
    const filtersAfter = canvas.getByTestId('users-filters-card').getBoundingClientRect();
    const cardAfter = canvas.getByTestId('users-directory-card').getBoundingClientRect();

    await expect(headingAfter.left).toBeCloseTo(headingBefore.left, 0);
    await expect(headingAfter.top).toBeCloseTo(headingBefore.top, 0);
    await expect(headingAfter.height).toBeCloseTo(headingBefore.height, 0);
    await expect(filtersAfter.left).toBeCloseTo(filtersBefore.left, 0);
    await expect(filtersAfter.top).toBeCloseTo(filtersBefore.top, 0);
    await expect(filtersAfter.width).toBeCloseTo(filtersBefore.width, 0);
    await expect(filtersAfter.height).toBeCloseTo(filtersBefore.height, 0);
    await expect(cardAfter.left).toBeCloseTo(cardBefore.left, 0);
    await expect(cardAfter.top).toBeCloseTo(cardBefore.top, 0);
    await expect(cardAfter.width).toBeCloseTo(cardBefore.width, 0);
    await expect(cardAfter.height).toBeCloseTo(cardBefore.height, 0);
  },
};
