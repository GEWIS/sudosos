// @vitest-environment happy-dom
import {
  can,
  createSudososQueryClient,
  SudososApiProvider,
  type PermissionEntry,
} from '@sudosos/api';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackofficeRouteTrees } from '../../../route-trees';
import { navItems, registerRoutes } from '../routes';
import { accessControlStoryI18n, ALL_ROLES, TREASURER_ROLE } from '../story-kit';

const mocks = vi.hoisted(() => ({ session: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
}));

type Handler = (request: Request) => Response | Promise<Response>;

const READ_ROLES: PermissionEntry = { action: 'get', relation: 'all', resource: 'Role', attributes: ['*'] };
const CREATE_ROLE: PermissionEntry = { action: 'create', relation: 'all', resource: 'Role', attributes: ['*'] };
const DELETE_ROLE: PermissionEntry = { action: 'delete', relation: 'all', resource: 'Role', attributes: ['*'] };

let host: HTMLDivElement;
let root: Root;
let handlers: Record<string, Handler>;
let requests: { method: string; path: string; body: string }[];

function grantSession(permissions: readonly PermissionEntry[]) {
  mocks.session.mockReturnValue({
    permissions,
    token: null,
    can: (...args: [never, never, string, string?]) => can(permissions, ...args),
  });
}

async function renderAt(path: string) {
  const rootRoute = createRootRoute({ component: Outlet });
  const authenticated = createRoute({
    getParentRoute: () => rootRoute,
    id: 'authenticated',
    component: Outlet,
  });
  const routes = registerRoutes({ authenticated } as unknown as BackofficeRouteTrees);
  const home = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => null });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, authenticated.addChildren([...routes.authenticated])]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={accessControlStoryI18n}>
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
    await router.load();
  });
  return router;
}

function findButton(name: string, scope: ParentNode = document.body): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll('button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name,
  );
}

async function click(element: HTMLElement | null | undefined) {
  expect(element).toBeTruthy();
  await act(async () => {
    element?.click();
  });
}

function typeInto(input: HTMLInputElement | null, value: string) {
  expect(input).toBeTruthy();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
    input?.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function dialog(): HTMLElement | null {
  return document.body.querySelector('[role="dialog"]');
}

function roleLinks(): string[] {
  return [...host.querySelectorAll('table a')].map((link) => link.textContent?.trim() ?? '');
}

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  requests = [];
  handlers = {
    'GET /rbac/roles': () => Response.json(ALL_ROLES),
    'GET /rbac/roles/22': () => Response.json(TREASURER_ROLE),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url);
      const key = `${request.method} ${pathname}`;
      requests.push({ method: request.method, path: pathname, body: await request.clone().text() });
      const handler = handlers[key];
      return handler
        ? handler(request)
        : Response.json({ code: 'NOT_FOUND', message: key }, { status: 404 });
    }),
  );
  grantSession([READ_ROLES, CREATE_ROLE]);
  await accessControlStoryI18n.changeLanguage('en');
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('RolesListView', () => {
  it('shows the not-found content and asks the server nothing without access', async () => {
    grantSession([CREATE_ROLE]);
    await renderAt('/access-control');

    expect(host.textContent).toContain('Page not found');
    expect(host.textContent).not.toContain('Filter roles');
    expect(requests.filter((request) => request.path.startsWith('/rbac'))).toEqual([]);
  });

  it('says the roles could not be loaded and loads them again on retry', async () => {
    let failed = false;
    handlers['GET /rbac/roles'] = () => {
      if (failed) return Response.json(ALL_ROLES);
      failed = true;
      return Response.json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'no' }, { status: 403 });
    };
    await renderAt('/access-control');

    await vi.waitFor(() => expect(host.textContent).toContain('The roles could not be loaded.'));
    await click(findButton('Try again', host));

    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));
    expect(host.textContent).not.toContain('The roles could not be loaded.');
  });

  it('reads the filter from the address and writes changes back to it', async () => {
    const router = await renderAt('/access-control?q=treas');
    const filter = host.querySelector<HTMLInputElement>('input[type="search"]');

    await vi.waitFor(() => expect(roleLinks()).toEqual(['Treasurer']));
    expect(filter?.value).toBe('treas');

    typeInto(filter, 'bar');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ q: 'bar' }));
    await vi.waitFor(() => expect(roleLinks()).toEqual(['Bar committee']));
  });

  it('opens a role from the list', async () => {
    const router = await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    await click([...host.querySelectorAll<HTMLAnchorElement>('table a')].find((a) => a.textContent === 'Treasurer'));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/access-control/roles/22'));
  });

  it('creates a role and opens it', async () => {
    handlers['POST /rbac/roles'] = () => Response.json({ id: 30, name: 'Treasury', systemDefault: false });
    handlers['GET /rbac/roles/30'] = () =>
      Response.json({ id: 30, name: 'Treasury', systemDefault: false, userTypes: [], permissions: [] });
    const router = await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    await click(findButton('New role', host));
    typeInto(dialog()?.querySelector('input') ?? null, '  Treasury ');
    await click(findButton('Create role', dialog() ?? undefined));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/access-control/roles/30'));
    const posts = requests.filter((request) => request.method === 'POST');
    expect(posts.map((request) => JSON.parse(request.body))).toEqual([{ name: 'Treasury' }]);
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it('keeps the dialog and the name when the server says the name is taken', async () => {
    handlers['POST /rbac/roles'] = () =>
      Response.json({ code: 'RESERVED_ROLE_NAME', message: 'reserved' }, { status: 400 });
    const router = await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    await click(findButton('New role', host));
    typeInto(dialog()?.querySelector('input') ?? null, 'Admins');
    await click(findButton('Create role', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain('A role with this name already exists.'),
    );
    expect(dialog()?.querySelector('input')?.value).toBe('Admins');
    expect(router.state.location.pathname).toBe('/access-control');
  });

  it('closes the new role dialog on cancel without sending anything', async () => {
    await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    await click(findButton('New role', host));
    typeInto(dialog()?.querySelector('input') ?? null, 'Draft');
    await click(findButton('Cancel', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('keeps the new role dialog open while the role is being created', async () => {
    handlers['POST /rbac/roles'] = () => new Promise<Response>(() => {});
    await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    await click(findButton('New role', host));
    typeInto(dialog()?.querySelector('input') ?? null, 'Treasury');
    await click(findButton('Create role', dialog() ?? undefined));
    await vi.waitFor(() => expect(requests.filter((request) => request.method === 'POST')).toHaveLength(1));
    await vi.waitFor(() =>
      expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true),
    );
    await click(findButton('Close', dialog() ?? undefined));

    expect(dialog()).not.toBeNull();
  });

  it('closes the new role dialog from its close button', async () => {
    await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    await click(findButton('New role', host));
    await click(findButton('Close', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it('leaves a modified click on a role to the browser', async () => {
    const router = await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));
    const link = [...host.querySelectorAll<HTMLAnchorElement>('table a')].find(
      (a) => a.textContent === 'Treasurer',
    );

    act(() => {
      link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    });

    expect(router.state.location.pathname).toBe('/access-control');
  });

  it('shows the sidebar entry only to sessions that may open access control', () => {
    const [item] = navItems;
    const user = { id: 1, type: 'MEMBER' };
    expect(
      item?.isAllowed({ user, token: 'tok', can: (...args) => can([READ_ROLES, CREATE_ROLE], ...args) }),
    ).toBe(true);
    expect(item?.isAllowed({ user, token: 'tok', can: (...args) => can([READ_ROLES], ...args) })).toBe(
      false,
    );
  });

  it('offers no new role without the create grant', async () => {
    grantSession([READ_ROLES, DELETE_ROLE]);
    await renderAt('/access-control');
    await vi.waitFor(() => expect(roleLinks()).toContain('Treasurer'));

    expect(findButton('New role', host)).toBeUndefined();
  });
});
