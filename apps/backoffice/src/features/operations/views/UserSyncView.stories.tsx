import {
  createSudososQueryClient,
  SudososApiProvider,
  type BackofficeAccessInput,
  type SessionUser,
  type UserSyncPreviewResponse,
  type UserSyncPreviewSource,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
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
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import {
  UserSyncContent,
  type UserSyncContentProps,
} from '../components/UserSyncContent';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserSyncAccessDenied, UserSyncWipFrame } from './UserSyncView';

const shellLocale = {
  shell: {
    title: 'Backoffice',
    goToWallet: 'Go to Wallet',
    nav: {
      label: 'Backoffice navigation',
      open: 'Open navigation',
      close: 'Close navigation',
      drawerTitle: 'Navigation',
      drawerDescription: 'Navigate between backoffice sections.',
      overview: 'Overview',
    },
  },
};

const i18n = createSudososI18n(authLocales, {
  en: { operations: en, ...shellLocale },
  nl: { operations: nl, ...shellLocale },
});

const SHELL_USER: SessionUser = {
  id: 1,
  type: 'LOCAL_ADMIN',
  firstName: 'Ada',
  lastName: 'Admin',
  email: 'ada@sudosos.nl',
};

const SHELL_ACCESS: BackofficeAccessInput = {
  user: SHELL_USER,
  token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ user: { id: 1 } }))}.sig`,
  can: () => true,
};

const PREVIEW: UserSyncPreviewResponse = {
  users: {
    passed: [{ id: 1, firstName: 'Ada', lastName: 'Lovelace', type: 'MEMBER' }],
    failed: [{ id: 2, firstName: '', lastName: '', type: 'MEMBER' }],
    skipped: [{ id: 3, firstName: 'Organ', lastName: '', type: 'ORGAN' }],
  },
};

const EMPTY: UserSyncPreviewResponse = {
  users: { passed: [], failed: [], skipped: [] },
};

const MANY_PREVIEW: UserSyncPreviewResponse = {
  users: {
    passed: Array.from({ length: 30 }, (_, index) => ({
      id: index + 1,
      firstName: 'Passed',
      lastName: `Member ${String(index + 1).padStart(2, '0')}`,
      type: 'MEMBER' as const,
    })),
    failed: Array.from({ length: 10 }, (_, index) => ({
      id: index + 31,
      firstName: 'Failed',
      lastName: `Member ${String(index + 1).padStart(2, '0')}`,
      type: 'MEMBER' as const,
    })),
    skipped: Array.from({ length: 8 }, (_, index) => ({
      id: index + 41,
      firstName: 'Skipped',
      lastName: `Member ${String(index + 1).padStart(2, '0')}`,
      type: 'MEMBER' as const,
    })),
  },
};

function UserSyncShellStory({
  children,
  maintenanceActive = false,
}: {
  children: ReactNode;
  maintenanceActive?: boolean;
}) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const content = (
      <BackofficeShellFrame
        access={SHELL_ACCESS}
        currentPathname="/operations/user-sync"
        maintenanceActive={maintenanceActive}
        navItems={[]}
        onRetryHydration={() => {}}
        onSignOut={() => {}}
        user={SHELL_USER}
        view="ready"
      >
        {children}
      </BackofficeShellFrame>
    );
    const root = createRootRoute({ component: () => <Outlet /> });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => content });
    const user = createRoute({
      getParentRoute: () => root,
      path: '/users/$userId',
      component: () => null,
    });
    return createRouter({
      routeTree: root.addChildren([home, user]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });

  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <div className="min-h-dvh bg-background text-foreground">
          <RouterProvider router={router} />
        </div>
      </SudososApiProvider>
    </I18nextProvider>
  );
}

function StoryRouter({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => <>{children}</>,
    });
    const user = createRoute({
      getParentRoute: () => root,
      path: '/users/$userId',
      component: () => null,
    });
    return createRouter({
      routeTree: root.addChildren([index, user]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });
  return <RouterProvider router={router} />;
}

const onSourceChange = fn();
const onRun = fn();
const onRetry = fn();

function StabilitySwapHarness(props: UserSyncContentProps) {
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
      <UserSyncContent
        {...props}
        data={loaded ? PREVIEW : null}
        pending={!loaded}
      />
    </div>
  );
}

const defaultArgs: UserSyncContentProps = {
  source: 'ALL',
  onSourceChange,
  onRun,
  onRetry,
  pending: false,
  data: null,
  error: null,
  announcement: '',
  canOpenUsers: true,
};

const meta: Meta<typeof UserSyncContent> = {
  title: 'Backoffice/Operations/User Sync',
  component: UserSyncContent,
  decorators: [
    (Story, context) =>
      context.parameters.shellFrame ? (
        <UserSyncShellStory maintenanceActive={Boolean(context.parameters.maintenanceActive)}>
          <Story />
        </UserSyncShellStory>
      ) : (
        <I18nextProvider i18n={i18n}>
          <StoryRouter>
            <div className="mx-auto flex max-w-[90rem] flex-col p-6 lg:h-dvh lg:min-h-[45rem]">
              <Story />
            </div>
          </StoryRouter>
        </I18nextProvider>
      ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onSourceChange.mockClear();
    onRun.mockClear();
    onRetry.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof UserSyncContent>;

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'User sync preview', level: 1 })).toBeVisible();
    await expect(canvas.getByRole('combobox', { name: 'Sync source' })).toHaveTextContent(
      'All configured sources',
    );
    await expect(canvas.getByRole('button', { name: 'Run preview' })).toBeEnabled();
    await expect(canvas.queryByTestId('user-sync-summary')).toBeNull();
    await expect(canvas.queryByRole('table')).toBeNull();
    await expect(within(document.body).queryByRole('dialog')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'How this works' }));
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog', { name: 'What this preview does' });
    await waitFor(() => expect(dialog).toBeVisible());
    await expect(within(dialog).getByText(/Nothing is saved and no accounts are changed\./)).toBeVisible();
    await expect(within(dialog).getByText('15-minute LDAP account and role fetch', { exact: false })).toBeVisible();
    await expect(within(dialog).getByText(/allowGewisSyncDelete/)).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());

    await userEvent.click(canvas.getByRole('button', { name: 'Run preview' }));
    await expect(onRun).toHaveBeenCalledTimes(1);
  },
};

export const Loading: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'User sync preview', level: 1 })).toBeVisible();
    await expect(canvas.getByTestId('user-sync-results')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByTestId('user-sync-count-passed')).toHaveTextContent('Passed');
    await expect(canvas.getByRole('button', { name: 'Run preview' })).toBeDisabled();
    await expect(canvas.queryByRole('table')).toBeNull();
  },
};

export const Loaded: Story = {
  args: { data: PREVIEW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('group', { name: 'Passed users' })).toHaveTextContent('1');
    await expect(canvas.getByRole('group', { name: 'Failed users' })).toHaveTextContent('1');
    await expect(canvas.getByRole('group', { name: 'Skipped users' })).toHaveTextContent('1');
    await expect(canvas.getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute(
      'href',
      '/users/1',
    );
    await expect(canvas.getByRole('button', { name: 'Run preview again' })).toBeEnabled();
    const controls = canvas.getByTestId('user-sync-controls').getBoundingClientRect();
    const results = canvas.getByTestId('user-sync-results').getBoundingClientRect();
    await expect(results.top - controls.bottom).toBeLessThanOrEqual(24);
    await userEvent.click(canvas.getByRole('tab', { name: /Failed/ }));
    await expect(canvas.getByText('#2')).toBeVisible();
    await userEvent.click(canvas.getByRole('tab', { name: /Skipped/ }));
    await expect(canvas.getByText('Organ')).toBeVisible();
  },
};

export const LoadedWithoutUserLinks: Story = {
  args: { data: PREVIEW, canOpenUsers: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Ada Lovelace')).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'Ada Lovelace' })).toBeNull();
  },
};

export const Empty: Story = {
  args: { data: EMPTY, announcement: 'Preview finished.' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No users were returned for this preview.')).toBeVisible();
    await expect(canvas.queryByRole('tablist')).toBeNull();
    await expect(canvas.getByRole('status')).toHaveTextContent('Preview finished.');
  },
};

export const Failed: Story = {
  args: { error: 'GEWISDB is not ready for syncing' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = canvas.getByRole('alert');
    await expect(alert).toHaveTextContent('Could not run the user sync preview.');
    await expect(alert).toHaveTextContent('GEWISDB is not ready for syncing');
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
    await expect(canvas.queryByTestId('user-sync-summary')).toBeNull();
  },
};

export const FailedWithPrevious: Story = {
  args: { data: PREVIEW, error: 'GEWISDB is not ready for syncing' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('GEWISDB is not ready for syncing');
    await expect(canvas.getByTestId('user-sync-summary')).toBeVisible();
    await expect(canvas.getByText('Ada Lovelace')).toBeVisible();
  },
};

export const Refreshing: Story = {
  args: { data: PREVIEW, pending: true, announcement: 'Preview finished.' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Refreshing preview…');
    await expect(canvas.getByRole('combobox', { name: 'Sync source' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Run preview again' })).toBeDisabled();
    await expect(canvas.getByText('Ada Lovelace')).toBeVisible();
  },
};

export const NotAuthorized: Story = {
  render: () => <UserSyncAccessDenied />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('No access to user sync');
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Your account does not have permission to preview user sync.',
    );
  },
};

export const WorkInProgress: Story = {
  parameters: { shellFrame: true },
  render: (args) => (
    <UserSyncWipFrame>
      <UserSyncContent {...args} disabled />
    </UserSyncWipFrame>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const notice = canvas.getByTestId('user-sync-wip');
    await expect(notice).toBeVisible();
    await expect(notice).toHaveTextContent('Work in progress - user sync preview is disabled');
    await expect(notice).toHaveTextContent('3,000 members');
    await expect(notice).toHaveTextContent('long-running task support');
    await expect(canvas.getByRole('link', { name: 'See PR #54 for the backend update.' })).toHaveAttribute(
      'href',
      'https://github.com/GEWIS/sudosos/pull/54',
    );
    const content = canvas.getByTestId('user-sync-wip-content');
    await expect(content).toHaveAttribute('aria-disabled', 'true');
    await expect(content).toHaveAttribute('inert');
    const controls = within(content).getByTestId('user-sync-controls');
    await expect(controls.querySelector('#user-sync-source')).toBeDisabled();
    await expect(controls.querySelector('button')).toBeDisabled();
    await expect(content.querySelector('button[aria-disabled="true"]')).toBeNull();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
  },
};

export const NarrowViewport: Story = {
  globals: { viewport: { value: 'phone' } },
  args: { data: PREVIEW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'User sync preview', level: 1 })).toBeVisible();
    await expect(canvas.getByTestId('user-sync-content')).toBeVisible();
    const content = canvas.getByTestId('user-sync-content').getBoundingClientRect();
    await expect(content.width).toBeLessThanOrEqual(window.innerWidth);
  },
};

export const DesktopShellFit: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { shellFrame: true },
  args: { data: MANY_PREVIEW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Passed Member 01' })).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas.getByTestId('user-sync-table-passed');
    await expect(body).not.toBeNull();
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  },
};

export const FullHdShellFit: Story = {
  globals: { viewport: { value: 'fullHd' } },
  parameters: { shellFrame: true },
  args: { data: MANY_PREVIEW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Passed Member 01' })).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas.getByTestId('user-sync-table-passed');
    await expect(body).not.toBeNull();
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  },
};

export const DesktopShellFitWithMaintenanceBanner: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { shellFrame: true, maintenanceActive: true },
  args: { data: MANY_PREVIEW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Passed Member 01' })).toBeVisible();
    await expect(canvas.getByText('SudoSOS is in maintenance')).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const summaryBefore = canvas.getByTestId('user-sync-summary').getBoundingClientRect();
    const resultsBefore = canvas.getByTestId('user-sync-results').getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));

    await expect(canvas.getByRole('button', { name: 'Run preview again' })).toBeVisible();
    const summaryAfter = canvas.getByTestId('user-sync-summary').getBoundingClientRect();
    const resultsAfter = canvas.getByTestId('user-sync-results').getBoundingClientRect();

    await expect(Math.abs(summaryAfter.height - summaryBefore.height)).toBeLessThanOrEqual(1);
    await expect(Math.abs(resultsAfter.height - resultsBefore.height)).toBeLessThanOrEqual(1);
  },
};

export const SourceSelection: Story = {
  args: { source: 'GEWISDB' as UserSyncPreviewSource },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('combobox', { name: 'Sync source' })).toHaveTextContent('GEWISDB');
  },
};
