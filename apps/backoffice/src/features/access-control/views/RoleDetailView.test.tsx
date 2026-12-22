// @vitest-environment happy-dom
import {
  can,
  createSudososQueryClient,
  SudososApiProvider,
  type PermissionEntry,
  type RoleWithPermissionsResponse,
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
import { registerRoutes } from '../routes';
import {
  accessControlStoryI18n,
  ALL_ROLES,
  ANNA,
  LDAP_ROLE,
  POINT_OF_SALE_ROLE,
  RBAC_VOCABULARY,
  TREASURER_ROLE,
} from '../story-kit';

const mocks = vi.hoisted(() => ({ session: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
}));

type Handler = (request: Request) => Response | Promise<Response>;

function grant(action: string, resource: string): PermissionEntry {
  return { action, relation: 'all', resource, attributes: ['*'] };
}

const ROLE_ADMIN = [
  grant('get', 'Role'),
  grant('update', 'Role'),
  grant('delete', 'Role'),
  grant('delete', 'Permission'),
];
const CREATE_INVOICE = grant('create', 'Invoice');
const TREASURER_PATH = '/rbac/roles/22';
const INVOICE_CREATE_PATH = `${TREASURER_PATH}/permissions/Invoice/create/all`;
const INVOICE_CREATE_LABEL = "Remove Create · Everyone's · Invoice";
const SELF_LOCKOUT = "This removes your own access to Create · Everyone's · Invoice right away.";
const PERMISSIONS_PATH = `${TREASURER_PATH}/permissions`;
const PERMISSION_ADMIN = [...ROLE_ADMIN, grant('create', 'Permission'), grant('delete', 'Invoice')];

let host: HTMLDivElement;
let root: Root;
let handlers: Record<string, Handler>;
let requests: { method: string; path: string }[];

function tokenWithRoleIds(roleIds: number[]): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const payload = { exp: Math.floor(Date.now() / 1000) + 3600, user: { id: 5 }, roleIds };
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`;
}

function grantSession(permissions: readonly PermissionEntry[], roleIds: number[] = []) {
  mocks.session.mockReturnValue({
    permissions,
    token: tokenWithRoleIds(roleIds),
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

function typeInto(input: HTMLInputElement | null | undefined, value: string) {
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

function count(method: string, path: string): number {
  return requests.filter((request) => request.method === method && request.path === path).length;
}

async function openTreasurer() {
  const router = await renderAt('/access-control/roles/22');
  await vi.waitFor(() => expect(host.querySelector('h1')?.textContent).toBe('Treasurer'));
  return router;
}

function selectedTab(): string | null | undefined {
  return host.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
}

async function chooseTab(name: string) {
  const tab = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (candidate) => candidate.textContent === name,
  );
  expect(tab).toBeTruthy();
  await act(async () => {
    tab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
}

async function openAddPermission() {
  grantSession(PERMISSION_ADMIN);
  await openTreasurer();
  await click(findButton('Add permission', host));
}

async function chooseInvoice() {
  await vi.waitFor(() =>
    expect(dialog()?.querySelector<HTMLButtonElement>('[role="combobox"]')?.disabled).toBe(false),
  );
  const trigger = dialog()?.querySelector<HTMLButtonElement>('[role="combobox"]');
  await act(async () => {
    trigger?.focus();
    trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await click(
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (option) => option.textContent === 'Invoice',
    ),
  );
}

function roleJson(role: RoleWithPermissionsResponse) {
  return () => Response.json(role);
}

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  requests = [];
  handlers = {
    'GET /rbac/roles': () => Response.json(ALL_ROLES),
    [`GET ${TREASURER_PATH}`]: roleJson(TREASURER_ROLE),
    [`GET ${TREASURER_PATH}/users`]: () =>
      Response.json({ _pagination: { take: 20, skip: 0, count: 1 }, records: [] }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname } = new URL(request.url);
      const key = `${request.method} ${pathname}`;
      requests.push({ method: request.method, path: pathname });
      const handler = handlers[key];
      return handler
        ? handler(request)
        : Response.json({ code: 'NOT_FOUND', message: key }, { status: 404 });
    }),
  );
  grantSession(ROLE_ADMIN);
  await accessControlStoryI18n.changeLanguage('en');
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('RoleDetailView access', () => {
  it('shows the not-found content and asks the server nothing without access', async () => {
    grantSession([grant('delete', 'Role')]);
    await renderAt('/access-control/roles/22');

    expect(host.textContent).toContain('Page not found');
    expect(requests).toEqual([]);
  });

  it('shows the not-found content for an id that is not a whole number, without a request', async () => {
    await renderAt('/access-control/roles/abc');

    expect(host.textContent).toContain('Page not found');
    expect(requests).toEqual([]);
  });

  it('shows the not-found content when the role does not exist', async () => {
    handlers['GET /rbac/roles/99'] = () =>
      Response.json({ code: 'ROLE_NOT_FOUND', message: 'gone' }, { status: 404 });
    await renderAt('/access-control/roles/99');

    await vi.waitFor(() => expect(host.textContent).toContain('Page not found'));
  });

  it('says the role could not be loaded and loads it again on retry', async () => {
    let failed = false;
    handlers[`GET ${TREASURER_PATH}`] = () => {
      if (failed) return Response.json(TREASURER_ROLE);
      failed = true;
      return Response.json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'no' }, { status: 403 });
    };
    await renderAt('/access-control/roles/22');

    await vi.waitFor(() => expect(host.textContent).toContain('The roles could not be loaded.'));
    await click(findButton('Try again', host));

    await vi.waitFor(() => expect(host.querySelector('h1')?.textContent).toBe('Treasurer'));
  });
});

describe('RoleDetailView role contents', () => {
  it('offers no changes on a system role', async () => {
    handlers['GET /rbac/roles/6'] = roleJson(POINT_OF_SALE_ROLE);
    await renderAt('/access-control/roles/6');

    await vi.waitFor(() =>
      expect(host.textContent).toContain(
        'System roles come from SudoSOS itself; their permissions cannot be changed here.',
      ),
    );
    expect(findButton('Rename', host)).toBeUndefined();
    expect(findButton('Delete', host)).toBeUndefined();
    expect([...host.querySelectorAll('button')].some((button) => button.getAttribute('aria-label')?.startsWith('Remove'))).toBe(false);
  });

  it.each([
    ['update', true, false],
    ['delete', false, true],
  ])('offers only the changes the session may make with %s:all:Role', async (action, rename, remove) => {
    grantSession([grant('get', 'Role'), grant(action, 'Role')]);
    await openTreasurer();

    expect(Boolean(findButton('Rename', host))).toBe(rename);
    expect(Boolean(findButton('Delete', host))).toBe(remove);
    expect(findButton(INVOICE_CREATE_LABEL, host)).toBeUndefined();
  });

  it('opens the people of the role from the address and loads them only on that tab', async () => {
    handlers[`GET ${TREASURER_PATH}/users`] = () =>
      Response.json({ _pagination: { take: 20, skip: 0, count: 1 }, records: [ANNA] });
    await openTreasurer();
    expect(count('GET', `${TREASURER_PATH}/users`)).toBe(0);

    act(() => root.unmount());
    root = createRoot(host);
    await renderAt('/access-control/roles/22?tab=people');

    await vi.waitFor(() => expect(host.textContent).toContain(ANNA.firstName));
    expect(selectedTab()).toBe('People');
    expect(findButton(INVOICE_CREATE_LABEL, host)).toBeUndefined();
  });

  it('keeps the chosen tab in the address', async () => {
    const router = await openTreasurer();

    await chooseTab('People');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ tab: 'people' }));

    await chooseTab('Permissions');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('shows the people while the role is still loading when the address asks for them', async () => {
    handlers[`GET ${TREASURER_PATH}`] = () => new Promise<Response>(() => {});
    await renderAt('/access-control/roles/22?tab=people');

    expect(selectedTab()).toBe('People');
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading people');
  });

  it('says which AD group decides who has the role', async () => {
    handlers[`GET /rbac/roles/${LDAP_ROLE.id}`] = roleJson(LDAP_ROLE);
    await renderAt(`/access-control/roles/${LDAP_ROLE.id}`);

    await vi.waitFor(() =>
      expect(host.textContent).toContain(`The AD group ${LDAP_ROLE.ldapGroup} decides who has this role.`),
    );
  });

  it('names the points of sale that use the role as a cashier role, only with the point of sale grant', async () => {
    handlers['GET /points-of-sale'] = () =>
      Response.json({
        _pagination: { take: 500, skip: 0, count: 2 },
        records: [
          { id: 1, name: 'BAC bar', cashierRoles: [{ id: 22, name: 'Treasurer' }] },
          { id: 2, name: 'Kiosk', cashierRoles: [{ id: 8, name: 'Seller' }] },
        ],
      });
    await openTreasurer();
    expect(host.textContent).not.toContain('Used as a cashier role at');
    expect(count('GET', '/points-of-sale')).toBe(0);

    act(() => root.unmount());
    root = createRoot(host);
    grantSession([...ROLE_ADMIN, grant('get', 'PointOfSale')]);
    await openTreasurer();

    await vi.waitFor(() => expect(host.textContent).toContain('Used as a cashier role at: BAC bar.'));
  });
});

describe('RoleDetailView rename and delete', () => {
  it('renames the role and shows the new name', async () => {
    handlers[`PUT ${TREASURER_PATH}`] = () => {
      handlers[`GET ${TREASURER_PATH}`] = roleJson({ ...TREASURER_ROLE, name: 'Treasury' });
      return Response.json({ id: 22, name: 'Treasury', systemDefault: false });
    };
    await openTreasurer();

    await click(findButton('Rename', host));
    typeInto(dialog()?.querySelector('input'), 'Treasury');
    await click(findButton('Rename', dialog() ?? undefined));

    await vi.waitFor(() => expect(host.querySelector('h1')?.textContent).toBe('Treasury'));
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it('keeps the rename dialog open with the save failure when the rename fails', async () => {
    handlers[`PUT ${TREASURER_PATH}`] = () =>
      Response.json({ code: 'VALIDATION_ERROR', message: 'bad' }, { status: 400 });
    await openTreasurer();

    await click(findButton('Rename', host));
    typeInto(dialog()?.querySelector('input'), 'Treasury');
    await click(findButton('Rename', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain('That did not save. Check your connection and try again.'),
    );
    expect(dialog()?.querySelector('input')?.value).toBe('Treasury');
    expect(host.querySelector('h1')?.textContent).toBe('Treasurer');
  });

  it('deletes the role and goes back to the list', async () => {
    handlers[`DELETE ${TREASURER_PATH}`] = () => new Response(null, { status: 204 });
    const router = await openTreasurer();

    await click(findButton('Delete', host));
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('1 person given this role directly'));
    expect(findButton('Remove my access', dialog() ?? undefined)).toBeUndefined();
    await click(findButton('Delete role', dialog() ?? undefined));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/access-control'));
    expect(count('DELETE', TREASURER_PATH)).toBe(1);
  });

  it('closes the rename, delete and remove dialogs from their close and cancel buttons', async () => {
    await openTreasurer();

    await click(findButton('Rename', host));
    await click(findButton('Close', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());

    await click(findButton('Rename', host));
    await click(findButton('Cancel', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());

    await click(findButton('Delete', host));
    await click(findButton('Close', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());

    await click(findButton('Delete', host));
    await click(findButton('Cancel', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());

    await click(findButton(INVOICE_CREATE_LABEL, host));
    await click(findButton('Close', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());

    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('keeps the rename dialog open while the rename is on its way', async () => {
    handlers[`PUT ${TREASURER_PATH}`] = () => new Promise<Response>(() => {});
    await openTreasurer();

    await click(findButton('Rename', host));
    typeInto(dialog()?.querySelector('input'), 'Treasury');
    await click(findButton('Rename', dialog() ?? undefined));
    await vi.waitFor(() => expect(count('PUT', TREASURER_PATH)).toBe(1));
    await vi.waitFor(() =>
      expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true),
    );
    await click(findButton('Close', dialog() ?? undefined));

    expect(dialog()).not.toBeNull();
    expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true);
  });

  it.each([
    ['delete', `DELETE ${TREASURER_PATH}`, 'Delete', 'Delete role'],
    ['remove', `DELETE ${INVOICE_CREATE_PATH}`, INVOICE_CREATE_LABEL, 'Remove'],
  ])('keeps the %s dialog open while the change is on its way', async (_case, key, open, submit) => {
    handlers[key] = () => new Promise<Response>(() => {});
    await openTreasurer();

    await click(findButton(open, host));
    await click(findButton(submit, dialog() ?? undefined));
    await vi.waitFor(() => expect(requests.filter((request) => request.method !== 'GET')).toHaveLength(1));
    await vi.waitFor(() =>
      expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true),
    );
    await click(findButton('Close', dialog() ?? undefined));

    expect(dialog()).not.toBeNull();
    expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true);
  });

  it('keeps the delete dialog open when the server refuses to leave nobody able to manage roles', async () => {
    handlers[`DELETE ${TREASURER_PATH}`] = () =>
      Response.json({ code: 'ROLE_MANAGEMENT_LOCKOUT', message: 'no' }, { status: 409 });
    const router = await openTreasurer();

    await click(findButton('Delete', host));
    await click(findButton('Delete role', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain(
        'This would leave nobody able to manage roles. Give another role this permission first.',
      ),
    );
    expect(router.state.location.pathname).toBe('/access-control/roles/22');
  });

  it('warns on delete when the session holds the role and would lose access through it', async () => {
    grantSession([...ROLE_ADMIN, CREATE_INVOICE], [22]);
    await openTreasurer();

    await click(findButton('Delete', host));

    await vi.waitFor(() => expect(dialog()?.textContent).toContain('This removes your own access to'));
    expect(findButton('Remove my access', dialog() ?? undefined)).toBeTruthy();
    expect(findButton('Delete role', dialog() ?? undefined)).toBeUndefined();
  });
});

describe('RoleDetailView add permission', () => {
  beforeEach(() => {
    handlers['GET /rbac/vocabulary'] = () => Response.json(RBAC_VOCABULARY);
  });

  it('adds a permission the session holds and says it applies right away', async () => {
    let body: unknown;
    handlers[`POST ${PERMISSIONS_PATH}`] = async (request) => {
      body = await request.json();
      return Response.json([]);
    };
    await openAddPermission();
    await chooseInvoice();
    await click(findButton('Add', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(host.textContent).toContain('Done. SudoSOS applies this right away to everyone with this role.'),
    );
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(body).toEqual([
      { entity: 'Invoice', action: 'delete', relation: 'all', attributes: ['*'] },
    ]);
  });

  it('loads the permissions to choose from only once the dialog opens, and again on retry', async () => {
    let failed = false;
    handlers['GET /rbac/vocabulary'] = () => {
      if (failed) return Response.json(RBAC_VOCABULARY);
      failed = true;
      return Response.json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'no' }, { status: 403 });
    };
    grantSession(PERMISSION_ADMIN);
    await openTreasurer();
    expect(count('GET', '/rbac/vocabulary')).toBe(0);

    await click(findButton('Add permission', host));
    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain('The permissions could not be loaded.'),
    );
    await click(findButton('Try again', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Resource'));
    expect(count('GET', '/rbac/vocabulary')).toBe(2);
  });

  it.each([
    ['DUPLICATE_PERMISSIONS', 400, 'This role already has this permission.', 1],
    ['ROLE_NOT_FOUND', 404, 'Someone else changed this role. The page now shows the current state.', 1],
    ['ROLE_ESCALATION', 403, 'You can only give permissions you have yourself.', 0],
  ])('keeps the dialog open on %s', async (code, status, message, reloads) => {
    handlers[`POST ${PERMISSIONS_PATH}`] = () => Response.json({ code, message: 'no' }, { status });
    await openAddPermission();
    await chooseInvoice();
    const loadsBefore = count('GET', TREASURER_PATH);
    await click(findButton('Add', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()?.textContent).toContain(message));
    await vi.waitFor(() => expect(count('GET', TREASURER_PATH)).toBe(loadsBefore + reloads));
    expect(host.textContent).not.toContain('Done. SudoSOS applies this');
  });

  it('closes on cancel without sending anything', async () => {
    await openAddPermission();
    await click(findButton('Cancel', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });
});

describe('RoleDetailView remove permission', () => {
  it('removes a permission and says it applies right away', async () => {
    handlers[`DELETE ${INVOICE_CREATE_PATH}`] = () => new Response(null, { status: 204 });
    await openTreasurer();

    await click(findButton(INVOICE_CREATE_LABEL, host));
    expect(dialog()?.textContent).toContain(
      "Remove Create · Everyone's · Invoice from Treasurer? Everyone with this role loses it right away.",
    );
    await click(findButton('Remove', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(host.textContent).toContain('Done. SudoSOS applies this right away to everyone with this role.'),
    );
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(count('DELETE', INVOICE_CREATE_PATH)).toBe(1);
  });

  it('closes the remove dialog on cancel without sending anything', async () => {
    await openTreasurer();

    await click(findButton(INVOICE_CREATE_LABEL, host));
    await click(findButton('Cancel', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('warns about the own access when the session holds the role and has no other source', async () => {
    grantSession([...ROLE_ADMIN, CREATE_INVOICE], [22]);
    await openTreasurer();
    await click(findButton(INVOICE_CREATE_LABEL, host));

    expect(dialog()?.textContent).toContain(SELF_LOCKOUT);
    expect(findButton('Remove my access', dialog() ?? undefined)).toBeTruthy();
    expect(findButton('Remove', dialog() ?? undefined)).toBeUndefined();
  });

  it.each([
    ['another role grants the same permission', [...ROLE_ADMIN, CREATE_INVOICE, CREATE_INVOICE], [22]],
    ['the session does not hold the role', [...ROLE_ADMIN, CREATE_INVOICE], [23]],
  ])('does not warn about the own access when %s', async (_case, permissions, roleIds) => {
    grantSession(permissions, roleIds);
    await openTreasurer();
    await click(findButton(INVOICE_CREATE_LABEL, host));

    expect(dialog()?.textContent).not.toContain(SELF_LOCKOUT);
    expect(findButton('Remove', dialog() ?? undefined)).toBeTruthy();
  });

  it('reloads the role when someone else changed it first', async () => {
    handlers[`DELETE ${INVOICE_CREATE_PATH}`] = () =>
      Response.json({ code: 'PERMISSION_NOT_FOUND', message: 'gone' }, { status: 404 });
    await openTreasurer();
    const loadsBefore = count('GET', TREASURER_PATH);

    await click(findButton(INVOICE_CREATE_LABEL, host));
    await click(findButton('Remove', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain(
        'Someone else changed this role. The page now shows the current state.',
      ),
    );
    await vi.waitFor(() => expect(count('GET', TREASURER_PATH)).toBe(loadsBefore + 1));
  });

  it('keeps the dialog open when the server refuses to leave nobody able to manage roles', async () => {
    handlers[`DELETE ${INVOICE_CREATE_PATH}`] = () =>
      Response.json({ code: 'ROLE_MANAGEMENT_LOCKOUT', message: 'no' }, { status: 409 });
    await openTreasurer();

    await click(findButton(INVOICE_CREATE_LABEL, host));
    await click(findButton('Remove', dialog() ?? undefined));

    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain(
        'This would leave nobody able to manage roles. Give another role this permission first.',
      ),
    );
    expect(host.textContent).not.toContain('Done. SudoSOS applies this');
    expect(count('GET', TREASURER_PATH)).toBe(1);
  });
});
