// @vitest-environment happy-dom
import {
  can,
  createSudososQueryClient,
  SudososApiProvider,
  type ApiKeyResponse,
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
import { apiKeysStoryI18n, REPORTING, SCOPE_OPTIONS, STORY_SECRET } from '../story-kit';

const mocks = vi.hoisted(() => ({ session: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Handler = () => Response | Promise<Response>;

const grant = (action: string, resource: string): PermissionEntry => ({
  action,
  relation: 'all',
  resource,
  attributes: ['*'],
});
const READER = [grant('get', 'ApiKey')];
const ADMIN = [
  ...['get', 'create', 'update', 'delete'].map((action) => grant(action, 'ApiKey')),
  ...SCOPE_OPTIONS.map(({ entity, action }) => grant(action, entity)),
];
const READ_INVOICES = { entity: 'Invoice', action: 'get', attributes: ['*'] };
const READ_TRANSFERS = { entity: 'Transfer', action: 'get', attributes: ['*'] };
const NARROW: ApiKeyResponse = { ...REPORTING, expiresOn: null, scopes: [READ_INVOICES] };

let host: HTMLDivElement;
let root: Root;
let apiKeys: readonly ApiKeyResponse[];
let handlers: Record<string, Handler>;
let requests: { key: string; body: unknown }[];
let client: ReturnType<typeof createSudososQueryClient>;

function grantSession(permissions: readonly PermissionEntry[]) {
  mocks.session.mockReturnValue({
    permissions,
    token: null,
    can: (...args: [never, never, string, string?]) => can(permissions, ...args),
  });
}

async function renderView() {
  const rootRoute = createRootRoute({ component: Outlet });
  const authenticated = createRoute({
    getParentRoute: () => rootRoute,
    id: 'authenticated',
    component: Outlet,
  });
  const routes = registerRoutes({ authenticated } as unknown as BackofficeRouteTrees);
  const user = createRoute({
    getParentRoute: () => rootRoute,
    path: '/users/$userId',
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([user, authenticated.addChildren([...routes.authenticated])]),
    history: createMemoryHistory({ initialEntries: ['/api-keys'] }),
  });
  client = createSudososQueryClient();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={apiKeysStoryI18n}>
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
    await router.load();
  });
}

const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');

function button(name: string, scope: ParentNode = document.body) {
  return [...scope.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === name,
  );
}

async function click(name: string) {
  const find = () => button(name, dialog() ?? document.body);
  await vi.waitFor(() => expect(find()).toBeDefined());
  await act(async () => find()!.click());
}

async function openMenu(name: string) {
  await vi.waitFor(() => expect(button(`Actions for ${name}`)).toBeDefined());
  await act(async () => {
    button(`Actions for ${name}`)!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
  });
}

async function shows(text: string) {
  await vi.waitFor(() => expect(document.body.textContent).toContain(text), { timeout: 3000 });
}

function checkbox(entity: string, action: string) {
  const group = [...dialog()!.querySelectorAll('[role="group"]')].find((candidate) =>
    candidate.textContent?.startsWith(entity),
  );
  const label = [...(group?.querySelectorAll('label') ?? [])].find((l) => l.textContent === action);
  return document.getElementById(label?.htmlFor ?? '');
}

async function toggle(entity: string, action: string) {
  await vi.waitFor(() => expect(checkbox(entity, action)).not.toBeNull());
  await act(async () => checkbox(entity, action)!.click());
}

async function typeName(value: string) {
  const input = dialog()!.querySelector<HTMLInputElement>('input[name="name"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const sent = (method: string) => requests.filter(({ key }) => key.startsWith(method));
const refusal = (code: string, status: number) => () =>
  Response.json({ code, message: code }, { status });

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  requests = [];
  apiKeys = [NARROW];
  handlers = {
    'GET /api-keys': () => Response.json(apiKeys),
    'GET /api-keys/scopes': () => Response.json(SCOPE_OPTIONS),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const key = `${request.method} ${new URL(request.url).pathname}`;
      const text = await request.clone().text();
      requests.push({ key, body: text ? JSON.parse(text) : undefined });
      return handlers[key]?.() ?? refusal('NOT_FOUND', 404)();
    }),
  );
  grantSession(ADMIN);
  await apiKeysStoryI18n.changeLanguage('en');
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('API keys page', () => {
  it('is hidden, and asks nothing, without the permission to read keys', async () => {
    grantSession([grant('create', 'ApiKey')]);
    await renderView();
    expect(host.textContent).toContain('Page not found');
    expect(requests).toEqual([]);
    const access = (permissions: PermissionEntry[]) =>
      navItems[0]!.isAllowed({
        can: (...args: [never, never, string, string?]) => can(permissions, ...args),
      } as never);
    expect(access([grant('create', 'ApiKey')])).toBe(false);
    expect(access(READER)).toBe(true);
  });

  it('lets a reader see every scope, without asking which scopes a key may have', async () => {
    grantSession(READER);
    apiKeys = [REPORTING];
    await renderView();
    await click('Reporting');
    expect(dialog()?.textContent).toContain('Including email addresses');
    expect(button('Save changes')).toBeUndefined();
    expect(requests.map(({ key }) => key)).toEqual(['GET /api-keys']);
  });

  it('keeps everything that was entered when creating fails, and forgets the secret after Done', async () => {
    handlers['POST /api-keys'] = refusal('INTERNAL', 500);
    await renderView();
    await click('New API key');
    await typeName('Member lookup');
    await toggle('User', 'Get');
    await click('Create key');
    await shows('That did not save. Check your connection and try again.');
    expect(sent('GET /api-keys').filter(({ key }) => key === 'GET /api-keys')).toHaveLength(2);

    handlers['POST /api-keys'] = () =>
      Response.json({ ...NARROW, id: 99, name: 'Member lookup', secret: STORY_SECRET });
    await click('Create key');
    await vi.waitFor(() =>
      expect(dialog()?.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(STORY_SECRET),
    );
    const [first, second] = sent('POST');
    expect(second).toEqual(first);
    expect(first?.body).toMatchObject({
      name: 'Member lookup',
      scopes: [{ entity: 'User', action: 'get', attributes: ['id', 'firstName', 'lastName'] }],
    });

    await act(async () => {
      dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialog()).not.toBeNull();
    await click('Done');
    expect(dialog()).toBeNull();
    await vi.waitFor(() => expect(client.getMutationCache().getAll()).toEqual([]));
  });

  it('selects the secret when copying fails', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    handlers['POST /api-keys/92/roll'] = () => Response.json({ ...NARROW, secret: STORY_SECRET });
    await renderView();
    await openMenu('Reporting');
    await click('Roll');
    await click('Roll key');
    await click('Copy');
    await shows('Copying failed.');
    const field = dialog()!.querySelector<HTMLInputElement>('input[readonly]')!;
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, STORY_SECRET.length]);
  });

  it('starts over from the current scopes when someone else changed the key', async () => {
    await renderView();
    await click('Reporting');
    await toggle('Balance', 'Get');
    apiKeys = [{ ...NARROW, revision: 5, scopes: [READ_TRANSFERS] }];
    handlers['PATCH /api-keys/92'] = refusal('API_KEY_CHANGED', 409);
    await click('Save changes');
    await shows('Someone else changed this key.');
    expect(checkbox('Invoice', 'Get')?.getAttribute('aria-checked')).toBe('false');
    expect(checkbox('Balance', 'Get')?.getAttribute('aria-checked')).toBe('false');
    expect(checkbox('Transfer', 'Get')?.getAttribute('aria-checked')).toBe('true');

    handlers['PATCH /api-keys/92'] = () => Response.json({ ...NARROW, revision: 6 });
    await toggle('Balance', 'Get');
    await click('Save changes');
    await shows('Saved. This applies right away.');
    expect(sent('PATCH').map(({ body }) => (body as { revision: number }).revision)).toEqual([4, 5]);
    expect(dialog()).toBeNull();
  });

  it('rolls with the new revision after an answer that got lost', async () => {
    await renderView();
    await openMenu('Reporting');
    await click('Roll');
    apiKeys = [{ ...NARROW, revision: 5 }];
    handlers['POST /api-keys/92/roll'] = () => Promise.reject(new TypeError('Failed to fetch'));
    await click('Roll key');
    await shows('We could not confirm the new key.');

    handlers['POST /api-keys/92/roll'] = () => Response.json({ ...NARROW, secret: STORY_SECRET });
    await click('Roll key');
    await shows('Copy the key now.');
    expect(sent('POST').map(({ body }) => body)).toEqual([
      { revision: 4, expiresOn: null },
      { revision: 5, expiresOn: null },
    ]);
  });

  it('revokes a key, and says so when someone else did already', async () => {
    handlers['DELETE /api-keys/92'] = refusal('API_KEY_NOT_FOUND', 404);
    await renderView();
    await openMenu('Reporting');
    await click('Revoke');
    await click('Revoke key');
    await shows('This key was already revoked.');
    await click('Cancel');

    handlers['DELETE /api-keys/92'] = () => new Response(null, { status: 204 });
    await openMenu('Reporting');
    await click('Revoke');
    apiKeys = [];
    await click('Revoke key');
    await shows('Reporting was revoked.');
    await shows('There are no API keys yet.');
  });
});
