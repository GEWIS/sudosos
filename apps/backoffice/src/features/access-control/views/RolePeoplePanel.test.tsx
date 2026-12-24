// @vitest-environment happy-dom
import {
  can,
  createSudososQueryClient,
  SudososApiProvider,
  type PermissionEntry,
  type RoleWithPermissionsResponse,
  type UserResponse,
} from '@sudosos/api';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessControlStoryI18n,
  ADMINS_ROLE,
  ANNA,
  BRAM,
  LDAP_ROLE,
  POINT_OF_SALE_ROLE,
} from '../story-kit';
import { RolePeoplePanel } from './RolePeoplePanel';

const mocks = vi.hoisted(() => ({ session: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
}));

type Handler = (request: Request) => Response | Promise<Response>;

interface SentRequest {
  method: string;
  path: string;
  params: URLSearchParams;
  body: string;
}

const ACTOR_ID = 5;
const ORGAN_ID = 40;

const TREASURER: RoleWithPermissionsResponse = {
  id: 22,
  name: 'Treasurer',
  systemDefault: false,
  permissions: [
    {
      entity: 'Invoice',
      actions: [{ action: 'get', relations: [{ relation: 'all', attributes: ['*'] }] }],
    },
  ],
};
const BEA: UserResponse = { ...ANNA, id: ACTOR_ID, firstName: 'Bea', lastName: 'Admin', memberId: 7005 };
const BAC: UserResponse = {
  ...ANNA,
  id: ORGAN_ID,
  firstName: 'BAC',
  lastName: '',
  type: 'ORGAN',
  memberId: undefined,
};

function grant(action: string, resource: string, relation = 'all'): PermissionEntry {
  return { action, relation, resource, attributes: ['*'] };
}

const GET_INVOICES = grant('get', 'Invoice');
const PEOPLE_ADMIN = [
  grant('get', 'Role'),
  grant('create', 'Roles'),
  grant('delete', 'Roles'),
  grant('get', 'User'),
  GET_INVOICES,
];

const SAVE_FAILED = 'That did not save. Check your connection and try again.';
const CHANGED = 'Someone else changed this role. The page now shows the current state.';

let host: HTMLDivElement;
let root: Root;
let handlers: Record<string, Handler>;
let requests: SentRequest[];
const onStatus = vi.fn();
const onPageChange = vi.fn();

function sessionToken(roleIds: number[]): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const payload = {
    exp: Math.floor(Date.now() / 1000) + 3600,
    user: { id: ACTOR_ID },
    organs: [{ id: ORGAN_ID }],
    roleIds,
  };
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`;
}

function grantSession(permissions: readonly PermissionEntry[], roleIds: number[] = []) {
  mocks.session.mockReturnValue({
    permissions,
    token: sessionToken(roleIds),
    can: (...args: [never, never, string, string?]) => can(permissions, ...args),
  });
}

function peoplePage(records: readonly UserResponse[], count = records.length) {
  return Response.json({ _pagination: { take: 20, skip: 0, count }, records });
}

function serveRolePeople(role: RoleWithPermissionsResponse, people: readonly UserResponse[]) {
  handlers[`GET /rbac/roles/${role.id}`] = () => Response.json(role);
  handlers[`GET /rbac/roles/${role.id}/users`] = () => peoplePage(people);
}

function serveSearch(found: readonly UserResponse[], holders: readonly UserResponse[] = []) {
  handlers['GET /users'] = (request) =>
    peoplePage(new URL(request.url).searchParams.has('assignedRoleIds') ? holders : found);
}

function PanelPage({
  role,
  initialPage,
  usedByCashiers,
}: {
  role: RoleWithPermissionsResponse;
  initialPage: number;
  usedByCashiers: boolean;
}) {
  const [page, setPage] = useState(initialPage);
  return (
    <RolePeoplePanel
      onPageChange={(next) => {
        onPageChange(next);
        setPage(next);
      }}
      onStatus={onStatus}
      page={page}
      role={role}
      usedByCashiers={usedByCashiers}
    />
  );
}

async function renderPanel({ role = TREASURER, initialPage = 1, usedByCashiers = false } = {}) {
  const rootRoute = createRootRoute({ component: Outlet });
  const panel = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <PanelPage initialPage={initialPage} role={role} usedByCashiers={usedByCashiers} />
    ),
  });
  const user = createRoute({
    getParentRoute: () => rootRoute,
    path: '/users/$userId',
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([panel, user]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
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
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Only direct assignments are listed.');
    expect(host.textContent).not.toContain('Loading people');
  });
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

function searchBox(): HTMLInputElement | null | undefined {
  return dialog()?.querySelector<HTMLInputElement>('[role="combobox"]');
}

function option(name: string): HTMLElement | undefined {
  return [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((element) =>
    element.textContent?.includes(name),
  );
}

function sent(method: string, path: string): SentRequest[] {
  return requests.filter((request) => request.method === method && request.path === path);
}

function writes(): SentRequest[] {
  return requests.filter((request) => request.method !== 'GET');
}

async function search(text: string, expected: string) {
  await click(findButton('Assign person', host));
  typeInto(searchBox(), text);
  await vi.waitFor(() => expect(option(expected)).toBeTruthy());
}

async function pick(text: string, name: string) {
  await search(text, name);
  await click(option(name));
}

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  requests = [];
  handlers = {};
  serveRolePeople(TREASURER, [ANNA]);
  serveSearch([BRAM, ANNA], [ANNA]);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname, searchParams } = new URL(request.url);
      const key = `${request.method} ${pathname}`;
      requests.push({
        method: request.method,
        path: pathname,
        params: searchParams,
        body: await request.text(),
      });
      const handler = handlers[key];
      return handler
        ? handler(request)
        : Response.json({ code: 'NOT_FOUND', message: key }, { status: 404 });
    }),
  );
  grantSession(PEOPLE_ADMIN);
  await accessControlStoryI18n.changeLanguage('en');
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('RolePeoplePanel list', () => {
  it('lists the people of the role and links them for someone who may open users', async () => {
    await renderPanel();

    expect(host.querySelector('a')?.textContent).toBe('Anna de Vries');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/users/31');
    expect(host.textContent).toContain('m7001');
    expect(sent('GET', '/users')).toEqual([]);
  });

  it('says the people could not be loaded and loads them again on retry', async () => {
    handlers['GET /rbac/roles/22/users'] = () =>
      Response.json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'no' }, { status: 403 });
    await renderPanel();
    expect(host.textContent).toContain('The people could not be loaded.');

    serveRolePeople(TREASURER, [ANNA]);
    await click(findButton('Try again', host));
    await vi.waitFor(() => expect(host.textContent).toContain('Anna de Vries'));
  });

  it('shows the last page when the address asks for a later one', async () => {
    handlers['GET /rbac/roles/22/users'] = (request) =>
      peoplePage(new URL(request.url).searchParams.get('skip') === '20' ? [ANNA] : [], 21);
    await renderPanel({ initialPage: 9 });

    await vi.waitFor(() => expect(host.textContent).toContain('Anna de Vries'));
    expect(host.textContent).toContain('Page 2 of 2 (21 people)');
    await click(findButton('Previous', host));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
  });
});

describe('RolePeoplePanel controls', () => {
  it.each([
    ['a system role', POINT_OF_SALE_ROLE],
    ['a role managed by the LDAP sync', LDAP_ROLE],
  ])('offers no changes on %s', async (_case, role) => {
    serveRolePeople(role, [ANNA]);
    await renderPanel({ role });

    expect(host.textContent).toContain('Anna de Vries');
    expect(findButton('Assign person', host)).toBeUndefined();
    expect(findButton('Remove Anna de Vries', host)).toBeUndefined();
  });

  it.each([
    { held: 'get User', permissions: [grant('get', 'User')], offered: false },
    { held: 'create Roles', permissions: [grant('create', 'Roles')], offered: false },
    { held: 'both', permissions: [grant('get', 'User'), grant('create', 'Roles')], offered: true },
  ])('needs create on Roles and access to users to assign: $held', async ({ permissions, offered }) => {
    grantSession([...permissions, GET_INVOICES]);
    await renderPanel();

    expect(Boolean(findButton('Assign person', host))).toBe(offered);
    expect(findButton('Remove Anna de Vries', host)).toBeUndefined();
  });

  it('disables assigning while the role holds a grant the session lacks', async () => {
    grantSession(PEOPLE_ADMIN.filter((entry) => entry !== GET_INVOICES));
    await renderPanel();

    expect(findButton('Assign person', host)?.disabled).toBe(true);
    expect(host.textContent).toContain('You can only give permissions you have yourself.');
    expect(findButton('Remove Anna de Vries', host)?.disabled).toBe(false);
  });

  it.each([
    { relation: 'own', allowed: 'Bea Admin', other: 'BAC' },
    { relation: 'organ', allowed: 'BAC', other: 'Bea Admin' },
  ])('offers only $allowed to a session with $relation scope', async ({ relation, allowed, other }) => {
    grantSession([
      grant('create', 'Roles', relation),
      grant('delete', 'Roles', relation),
      grant('get', 'User'),
      GET_INVOICES,
    ]);
    serveRolePeople(TREASURER, [ANNA, BEA, BAC]);
    serveSearch([ANNA, BEA, BAC]);
    await renderPanel();

    expect(findButton(`Remove ${allowed}`, host)).toBeTruthy();
    expect(findButton(`Remove ${other}`, host)).toBeUndefined();
    expect(findButton('Remove Anna de Vries', host)).toBeUndefined();

    await search('a', allowed);
    expect(option(allowed)?.getAttribute('aria-disabled')).toBeNull();
    for (const name of [other, 'Anna de Vries']) {
      expect(option(name)?.getAttribute('aria-disabled')).toBe('true');
      expect(option(name)?.textContent).toContain('You cannot assign this person');
    }
  });
});

describe('RolePeoplePanel assign', () => {
  it('finds who already has the role with one extra search and lets nobody pick them', async () => {
    await renderPanel();
    await search('700', 'Anna de Vries');

    expect(option('Anna de Vries')?.textContent).toContain('Has this role');
    expect(option('Anna de Vries')?.getAttribute('aria-disabled')).toBe('true');
    expect(option('Brammetje')?.textContent).toContain('m7002 · Inactive');
    expect(sent('GET', '/users').map(({ params }) => params.toString())).toEqual([
      'search=700&take=20&skip=0',
      'search=700&take=20&skip=0&assignedRoleIds=22',
    ]);

    await click(option('Anna de Vries'));
    expect(findButton('Assign', dialog() ?? undefined)?.disabled).toBe(true);
  });

  it('assigns the picked person, reloads the list and reports it', async () => {
    serveRolePeople(TREASURER, []);
    serveSearch([ANNA]);
    handlers['POST /users/31/roles'] = () => {
      serveRolePeople(TREASURER, [ANNA]);
      return new Response(null, { status: 204 });
    };
    await renderPanel({ usedByCashiers: true });
    expect(host.textContent).toContain('Nobody has been given this role directly.');

    await pick('7001', 'Anna de Vries');
    expect(searchBox()?.value).toBe('Anna de Vries');
    expect(dialog()?.textContent).not.toContain('can manage roles and permissions');
    await click(findButton('Assign', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(sent('POST', '/users/31/roles')[0]?.body ?? '')).toEqual({ roleId: 22 });
    expect(host.textContent).toContain('Anna de Vries');
    expect(onStatus).toHaveBeenCalledExactlyOnceWith({
      kind: 'assigned',
      name: 'Anna de Vries',
      usedByCashiers: true,
    });
  });

  it('warns about full control in the same dialog and sends nothing on cancel', async () => {
    grantSession([...PEOPLE_ADMIN, grant('update', 'Role')]);
    serveRolePeople(ADMINS_ROLE, []);
    serveSearch([ANNA]);
    handlers['POST /users/31/roles'] = () => new Response(null, { status: 204 });
    await renderPanel({ role: ADMINS_ROLE });

    await pick('7001', 'Anna de Vries');
    expect(dialog()?.textContent).toContain(
      'Admins can manage roles and permissions. Anna de Vries could give themselves any access in SudoSOS. Assign anyway?',
    );
    await click(findButton('Cancel', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(writes()).toEqual([]);

    await click(findButton('Assign person', host));
    expect(searchBox()?.value).toBe('');
    typeInto(searchBox(), '7001');
    await vi.waitFor(() => expect(option('Anna de Vries')).toBeTruthy());
    await click(option('Anna de Vries'));
    await click(findButton('Assign', dialog() ?? undefined));
    await vi.waitFor(() => expect(sent('POST', '/users/31/roles')).toHaveLength(1));
  });

  it('says the search failed and searches again on retry', async () => {
    handlers['GET /users'] = () =>
      Response.json({ code: 'INTERNAL_SERVER_ERROR', message: 'no' }, { status: 500 });
    await renderPanel();
    await click(findButton('Assign person', host));
    typeInto(searchBox(), 'bram');
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('The search failed.'));

    serveSearch([BRAM]);
    await click(findButton('Try again', dialog() ?? undefined));
    await vi.waitFor(() => expect(option('Brammetje')).toBeTruthy());
  });

  it.each([
    [500, 'INTERNAL_SERVER_ERROR', SAVE_FAILED],
    [403, 'ROLE_ESCALATION', 'You can only give permissions you have yourself.'],
  ])('keeps the picked person in the dialog after a %i %s', async (status, code, copy) => {
    serveSearch([ANNA]);
    handlers['POST /users/31/roles'] = () => Response.json({ code, message: 'no' }, { status });
    await renderPanel();
    await pick('7001', 'Anna de Vries');
    await click(findButton('Assign', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()?.textContent).toContain(copy));
    expect(searchBox()?.value).toBe('Anna de Vries');
    expect(sent('GET', '/rbac/roles/22')).toEqual([]);
    expect(onStatus).not.toHaveBeenCalled();

    typeInto(searchBox(), 'Bram');
    await vi.waitFor(() => expect(dialog()?.textContent).not.toContain(copy));
  });

  it.each(['USER_NOT_FOUND', 'ROLE_NOT_FOUND'])(
    'reloads the role and its people after %s',
    async (code) => {
      serveSearch([ANNA]);
      handlers['POST /users/31/roles'] = () =>
        Response.json({ code, message: 'gone' }, { status: 404 });
      await renderPanel();
      const peopleLoads = sent('GET', '/rbac/roles/22/users').length;
      await pick('7001', 'Anna de Vries');
      await click(findButton('Assign', dialog() ?? undefined));

      await vi.waitFor(() => expect(dialog()?.textContent).toContain(CHANGED));
      await vi.waitFor(() => expect(sent('GET', '/rbac/roles/22')).toHaveLength(1));
      await vi.waitFor(() =>
        expect(sent('GET', '/rbac/roles/22/users')).toHaveLength(peopleLoads + 1),
      );
      expect(searchBox()?.value).toBe('Anna de Vries');
    },
  );

  it('stays open and sends once while the assignment is on its way', async () => {
    serveSearch([ANNA]);
    handlers['POST /users/31/roles'] = () => new Promise<Response>(() => {});
    await renderPanel();
    await pick('7001', 'Anna de Vries');
    await click(findButton('Assign', dialog() ?? undefined));
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    await vi.waitFor(() =>
      expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true),
    );
    await click(findButton('Assign', dialog() ?? undefined));
    await click(findButton('Close', dialog() ?? undefined));

    expect(dialog()).not.toBeNull();
    expect(writes()).toHaveLength(1);
  });
});

describe('RolePeoplePanel remove', () => {
  it('removes a person after the confirm and reports it', async () => {
    handlers['DELETE /users/31/roles/22'] = () => {
      serveRolePeople(TREASURER, []);
      return new Response(null, { status: 204 });
    };
    await renderPanel();
    await click(findButton('Remove Anna de Vries', host));
    expect(dialog()?.textContent).toContain(
      'Remove Treasurer from Anna de Vries? They lose it within 30 minutes.',
    );
    await click(findButton('Remove', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(sent('DELETE', '/users/31/roles/22')).toHaveLength(1);
    expect(host.textContent).toContain('Nobody has been given this role directly.');
    expect(onPageChange).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenCalledExactlyOnceWith({
      kind: 'person-removed',
      name: 'Anna de Vries',
      usedByCashiers: false,
    });
  });

  it('goes back a page after removing the last person on it', async () => {
    let count = 21;
    handlers['GET /rbac/roles/22/users'] = (request) => {
      const isSecondPage = new URL(request.url).searchParams.get('skip') === '20';
      return peoplePage(isSecondPage ? (count > 20 ? [ANNA] : []) : [BRAM], count);
    };
    handlers['DELETE /users/31/roles/22'] = () => {
      count = 20;
      return new Response(null, { status: 204 });
    };
    await renderPanel({ initialPage: 2 });
    await click(findButton('Remove Anna de Vries', host));
    await click(findButton('Remove', dialog() ?? undefined));

    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1));
    await vi.waitFor(() => expect(host.textContent).toContain('Page 1 of 1 (20 people)'));
    expect(host.textContent).toContain('Brammetje');
  });

  it('warns when removing yourself takes away your own access, and cancel sends nothing', async () => {
    grantSession(PEOPLE_ADMIN, [22]);
    serveRolePeople(TREASURER, [BEA, ANNA]);
    await renderPanel();

    await click(findButton('Remove Bea Admin', host));
    expect(dialog()?.textContent).toContain(
      "This removes your own access to Get · Everyone's · Invoice right away. You may not be able to undo it. Continue?",
    );
    expect(findButton('Remove my access', dialog() ?? undefined)).toBeTruthy();
    await click(findButton('Cancel', dialog() ?? undefined));
    await vi.waitFor(() => expect(dialog()).toBeNull());

    await click(findButton('Remove Anna de Vries', host));
    expect(dialog()?.textContent).toContain('Remove Treasurer from Anna de Vries?');
    expect(writes()).toEqual([]);
  });

  it('does not warn about your own access when another role grants the same', async () => {
    grantSession([...PEOPLE_ADMIN, GET_INVOICES], [22]);
    serveRolePeople(TREASURER, [BEA]);
    await renderPanel();
    await click(findButton('Remove Bea Admin', host));

    expect(dialog()?.textContent).toContain('Remove Treasurer from Bea Admin?');
    expect(findButton('Remove my access', dialog() ?? undefined)).toBeUndefined();
  });

  it.each([
    [500, 'INTERNAL_SERVER_ERROR', SAVE_FAILED, 0],
    [
      409,
      'ROLE_MANAGEMENT_LOCKOUT',
      'This would leave nobody able to manage roles. Give another role this permission first.',
      0,
    ],
    [404, 'USER_NOT_FOUND', CHANGED, 1],
  ])('keeps the confirm open after a %i %s', async (status, code, copy, roleLoads) => {
    handlers['DELETE /users/31/roles/22'] = () =>
      Response.json({ code, message: 'no' }, { status });
    await renderPanel();
    await click(findButton('Remove Anna de Vries', host));
    await click(findButton('Remove', dialog() ?? undefined));

    await vi.waitFor(() => expect(dialog()?.textContent).toContain(copy));
    await vi.waitFor(() => expect(sent('GET', '/rbac/roles/22')).toHaveLength(roleLoads));
    expect(onStatus).not.toHaveBeenCalled();
  });

  it('stays open while the removal is on its way', async () => {
    handlers['DELETE /users/31/roles/22'] = () => new Promise<Response>(() => {});
    await renderPanel();
    await click(findButton('Remove Anna de Vries', host));
    await click(findButton('Remove', dialog() ?? undefined));
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    await vi.waitFor(() =>
      expect(findButton('Cancel', dialog() ?? undefined)?.disabled).toBe(true),
    );
    await click(findButton('Close', dialog() ?? undefined));

    expect(dialog()).not.toBeNull();
  });
});
