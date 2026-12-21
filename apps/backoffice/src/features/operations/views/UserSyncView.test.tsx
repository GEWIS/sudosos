// @vitest-environment happy-dom
import type * as SudososApiModule from '@sudosos/api';
import type { UserSyncPreviewResponse } from '@sudosos/api';
import type * as RouterModule from '@tanstack/react-router';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleBackofficeRouteTree, createBackofficeRouteTrees } from '../../../route-trees';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';
import {
  USER_SYNC_BACKEND_TASKS_PR_URL,
  UserSyncPreview,
  UserSyncView,
} from './UserSyncView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  can: vi.fn(),
  preview: vi.fn(),
  run: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof SudososApiModule>()),
  useSession: mocks.session,
  useUserSyncPreview: () => mocks.preview(),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof RouterModule>()),
  Link: ({
    to,
    params,
    children,
    className,
  }: {
    to: string;
    params?: Record<string, string>;
    children?: ReactNode;
    className?: string;
  }) => {
    const resolved = params?.userId ? to.replace('$userId', params.userId) : to;
    return (
      <a className={className} href={`/backoffice${resolved}`}>
        {children}
      </a>
    );
  },
}));

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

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

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function buttonByText(text: string, container: ParentNode = document.body): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === text,
  );
}

function findTriggerByLabel(labelText: string): HTMLElement {
  const label = [...document.body.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText,
  );
  const forId = label?.getAttribute('for');
  if (!forId) throw new Error(`Label "${labelText}" not found`);
  const trigger = document.body.querySelector<HTMLElement>(`[id="${forId}"]`);
  if (!trigger) throw new Error(`Control for label "${labelText}" not found`);
  return trigger;
}

function selectOptionByLabel(labelText: string, optionText: string) {
  const trigger = findTriggerByLabel(labelText);
  act(() => {
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
  });
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.trim() === optionText,
  );
  if (!option) throw new Error(`Option "${optionText}" not found for "${labelText}"`);
  act(() => {
    option.click();
  });
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setPermissions(options: { sync?: boolean; users?: boolean } = {}) {
  const sync = options.sync ?? true;
  const users = options.users ?? true;
  mocks.can.mockImplementation((action: string, _relation: unknown, resource: string, attribute?: string) => {
    if (resource !== 'User') return false;
    if (action === 'update' && attribute === '*') return sync;
    if (action === 'get' && ['id', 'firstName', 'lastName'].includes(attribute ?? '')) return users;
    return false;
  });
}

function previewState(patch: Record<string, unknown> = {}) {
  return {
    run: mocks.run,
    pending: false,
    data: null,
    error: null,
    reset: mocks.reset,
    ...patch,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setPermissions();
  mocks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN' },
    organs: [],
    overrideMaintenance: true,
    can: (...args: unknown[]) => mocks.can(...args),
  });
  mocks.preview.mockReturnValue(previewState());
  mocks.run.mockResolvedValue(PREVIEW);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('UserSyncView', () => {
  it('shows a no-access alert without invoking the preview when the wildcard update grant is missing', () => {
    setPermissions({ sync: false });
    render(<UserSyncView />);

    expect(host.textContent).toContain('No access to user sync');
    expect(host.textContent).toContain('Your account does not have permission to preview user sync.');
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it('shows the greyed-out WIP notice linking PR 54 and disables the preview', () => {
    render(<UserSyncView />);

    const notice = host.querySelector('[data-testid="user-sync-wip"]');
    expect(notice?.textContent).toContain('Work in progress - user sync preview is disabled');
    expect(notice?.textContent).toContain('3,000 members');
    expect(notice?.textContent).toContain('long-running task support');
    const link = notice?.querySelector<HTMLAnchorElement>('a');
    expect(link?.textContent).toBe('See PR #54 for the backend update.');
    expect(link?.getAttribute('href')).toBe(USER_SYNC_BACKEND_TASKS_PR_URL);

    const content = host.querySelector('[data-testid="user-sync-wip-content"]');
    expect(content?.getAttribute('aria-disabled')).toBe('true');
    expect(content?.hasAttribute('inert')).toBe(true);
    expect(content?.className).toContain('opacity-60');
    expect(content?.className).toContain('grayscale');
    expect(content?.className).toContain('pointer-events-none');
    expect(findTriggerByLabel('Sync source')).toHaveProperty('disabled', true);
    expect(buttonByText('Run preview')?.disabled).toBe(true);
    expect(buttonByText('How this works')?.disabled).toBe(true);
    expect(mocks.run).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="user-sync-summary"]')).toBeNull();
    expect(host.querySelector('table')).toBeNull();
  });

  it('shows explicit run controls and opens the dry-run explanation dialog without a request on mount', async () => {
    render(<UserSyncPreview />);

    expect(host.textContent).toContain('User sync preview');
    expect(findTriggerByLabel('Sync source').textContent).toContain('All configured sources');
    expect(buttonByText('Run preview')).toBeDefined();
    expect(host.querySelector('[data-testid="user-sync-summary"]')).toBeNull();
    expect(host.querySelector('table')).toBeNull();
    expect(mocks.run).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    act(() => buttonByText('How this works')?.click());
    await flushMicrotasks();

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('What this preview does');
    expect(dialog?.textContent).toContain('Nothing is saved and no accounts are changed.');
    expect(dialog?.textContent).toContain('15-minute LDAP account and role fetch');
    expect(dialog?.textContent).toContain('allowGewisSyncDelete');
    expect(mocks.run).not.toHaveBeenCalled();

    act(() => dialog?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click());
    await flushMicrotasks();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('runs with the selected source and keeps it selected after switching', async () => {
    render(<UserSyncPreview />);
    act(() => buttonByText('Run preview', host)?.click());
    await flushMicrotasks();
    expect(mocks.run).toHaveBeenCalledWith('ALL');

    selectOptionByLabel('Sync source', 'GEWISDB');
    expect(findTriggerByLabel('Sync source').textContent).toContain('GEWISDB');
    act(() => buttonByText('Run preview', host)?.click());
    await flushMicrotasks();
    expect(mocks.run).toHaveBeenLastCalledWith('GEWISDB');
  });

  it('renders counts, tabs, fallback names and user links gate-controlled', () => {
    mocks.preview.mockReturnValue(previewState({ data: PREVIEW }));
    render(<UserSyncPreview />);

    expect(host.querySelector('[data-testid="user-sync-count-passed"]')?.textContent).toContain('Passed');
    expect(host.querySelector('[data-testid="user-sync-count-passed"]')?.textContent).toContain('1');
    expect(host.querySelector('[data-testid="user-sync-count-failed"]')?.textContent).toContain('1');
    expect(host.querySelector('[data-testid="user-sync-count-skipped"]')?.textContent).toContain('1');
    const link = host.querySelector<HTMLAnchorElement>('a');
    expect(link?.textContent).toBe('Ada Lovelace');
    expect(link?.getAttribute('href')).toBe('/backoffice/users/1');
    expect(host.textContent).toContain('MEMBER');
    act(() => buttonByText('Run preview again', host)?.click());
    expect(mocks.run).toHaveBeenCalledWith('ALL');

    setPermissions({ sync: true, users: false });
    render(<UserSyncPreview />);
    expect(host.querySelectorAll('a')).toHaveLength(0);
    expect(host.textContent).toContain('Ada Lovelace');
  });

  it('shows a failed first run with the message and a retry without results', () => {
    mocks.preview.mockReturnValue(
      previewState({ error: new Error('No sync services are available.') }),
    );
    render(<UserSyncPreview />);

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not run the user sync preview.');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'No sync services are available.',
    );
    expect(host.querySelector('[data-testid="user-sync-summary"]')).toBeNull();
    act(() => buttonByText('Retry', host)?.click());
    expect(mocks.run).toHaveBeenCalledWith('ALL');
  });

  it('keeps previous results visible while refreshing or after a failed re-run', () => {
    mocks.preview.mockReturnValue(previewState({ data: PREVIEW, pending: true }));
    render(<UserSyncPreview />);

    expect(host.querySelector('[role="status"]')?.textContent).toBe('Refreshing preview…');
    expect(host.querySelector('[data-testid="user-sync-summary"]')).not.toBeNull();
    expect(findTriggerByLabel('Sync source')).toHaveProperty('disabled', true);
    expect(buttonByText('Run preview again', host)?.disabled).toBe(true);

    mocks.preview.mockReturnValue(
      previewState({ data: PREVIEW, error: new Error('GEWISDB is not ready for syncing') }),
    );
    render(<UserSyncPreview />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'GEWISDB is not ready for syncing',
    );
    expect(host.querySelector('[data-testid="user-sync-summary"]')).not.toBeNull();
    expect(host.textContent).toContain('Ada Lovelace');
    act(() => buttonByText('Retry', host)?.click());
    expect(mocks.run).toHaveBeenCalledWith('ALL');
  });

  it('shows the empty state when all three result lists are empty', () => {
    mocks.preview.mockReturnValue(previewState({ data: EMPTY }));
    render(<UserSyncPreview />);

    expect(host.textContent).toContain('No users were returned for this preview.');
    expect(host.querySelector('[role="tablist"]')).toBeNull();
  });
});

describe('operations routes include user sync', () => {
  it('registers the user-sync nav guard and authenticated route', () => {
    expect(navItems).toHaveLength(3);
    const item = navItems.find((candidate) => candidate.id === 'user-sync');
    expect(item).toMatchObject({
      domain: 'operations',
      order: 3,
      to: '/operations/user-sync',
      labelKey: 'operations.userSync.nav',
    });
    expect(
      item?.isAllowed({
        user: { id: 1, type: 'LOCAL_USER' },
        token: 'tok',
        can: (action, _relation, resource, attribute) =>
          action === 'update' && resource === 'User' && attribute === '*',
      }),
    ).toBe(true);
    for (const can of [
      (action: string, _relation: unknown, resource: string) =>
        action === 'get' && resource === 'User',
      (action: string, relation: unknown, resource: string, attribute?: string) =>
        action === 'update' &&
        relation === 'all' &&
        resource === 'User' &&
        attribute === 'active',
    ]) {
      expect(
        item?.isAllowed({
          user: { id: 1, type: 'LOCAL_USER' },
          token: 'tok',
          can,
        }),
      ).toBe(false);
    }

    const trees = createBackofficeRouteTrees();
    const routes = registerRoutes(trees);
    const routeTree = assembleBackofficeRouteTree(trees, routes);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/operations/user-sync'] }),
      context: undefined!,
    });
    expect(Object.keys(router.routesById)).toEqual(
      expect.arrayContaining(['/authenticated/operations/user-sync']),
    );
  });
});
