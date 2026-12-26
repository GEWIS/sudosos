// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
} from '@sudosos/api';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navItems, registerRoutes } from '../routes';
import { auditLogStoryI18n, SAMPLE_ENTRIES } from '../story-kit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const JAN = { id: 7, firstName: 'Jan', lastName: 'de Vries', type: 'MEMBER', active: true, deleted: false };
const PIET = { id: 8, firstName: 'Piet', lastName: 'Pietersen', type: 'MEMBER', active: false, deleted: true };

let calls: URL[] = [];
let respond: (url: URL) => Response | undefined;
let root: Root;
let container: HTMLDivElement;

function page(records: readonly unknown[], count = records.length) {
  return Response.json({ _pagination: { take: 25, skip: 0, count }, records });
}

function makeSession(resources: readonly string[]): AuthenticationResponse {
  const claims = { user: { id: 42 }, acceptedToS: 'ACCEPTED', exp: Math.floor(Date.now() / 1000) + 3600 };
  return {
    token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(claims))}.sig`,
    acceptedToS: 'ACCEPTED',
    user: { id: 42, firstName: 'Ada', lastName: 'Reader', type: 'MEMBER', active: true },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'Reader',
        permissions: resources.map((entity) => ({
          entity,
          actions: [{ action: 'get', relations: [{ relation: 'all', attributes: ['*'] }] }],
        })),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

async function render(path: string, resources: readonly string[] = ['AuditLog', 'User', 'Product']) {
  const session = makeSession(resources);
  setTokenInStorage(session.token);
  const rootRoute = createRootRoute({ component: Outlet });
  const routes = registerRoutes({ authenticated: rootRoute } as unknown as Parameters<typeof registerRoutes>[0]);
  const queryClient = createSudososQueryClient();
  const router = createRouter({
    routeTree: rootRoute.addChildren([...routes.authenticated]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient },
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={auditLogStoryI18n}>
        <SudososApiProvider initialSession={session} queryClient={queryClient}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  return router;
}

function button(text: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
}

async function seen(text: string) {
  await vi.waitFor(() => expect(document.body.textContent).toContain(text));
}

async function click(text: string) {
  await vi.waitFor(() => expect(button(text)).toBeDefined());
  await act(async () => button(text)!.click());
}

function personField() {
  return document.body.querySelector<HTMLInputElement>('input[role="combobox"]');
}

async function typeInto(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function logCalls() {
  return calls.filter((url) => url.pathname.endsWith('/audit-logs'));
}

beforeEach(() => {
  calls = [];
  respond = () => undefined;
  configureApiClient({ baseUrl: 'http://api.test' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      calls.push(url);
      const answer = respond(url);
      if (answer) return answer;
      if (url.pathname.endsWith('/audit-logs')) return page(SAMPLE_ENTRIES, 64);
      if (url.pathname.endsWith('/users')) return page([url.searchParams.get('deleted') === 'true' ? PIET : JAN]);
      if (url.pathname.endsWith('/users/8')) return Response.json(PIET);
      return Response.json({}, { status: 404 });
    }),
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

describe('audit log', () => {
  it('opens an entry in the URL and shows everything about its object or person', async () => {
    const router = await render('/audit-log?page=2&by=people');
    await click('Updated product');
    expect(router.state.location.search).toEqual({ page: '2', by: 'people', open: '30' });
    await seen('€1.00 → €1.20');

    await click('All changes to this object');
    expect(router.state.location.search).toEqual({ kind: 'Product', id: '12' });
    await vi.waitFor(() => expect(logCalls().at(-1)!.searchParams.get('entityId')).toBe('12'));
    expect(logCalls().at(-1)!.searchParams.getAll('entityType')).toEqual(['Product']);

    await click('Updated product');
    await click('All changes by this person');
    expect(router.state.location.search).toEqual({ actor: '8' });
    expect(personField()!.value).toBe('Piet Pietersen');
    expect(calls.some((url) => url.pathname.includes('/users'))).toBe(false);
  });

  it('marks an API key and finds everything it changed', async () => {
    const [change] = SAMPLE_ENTRIES;
    respond = (url) =>
      url.pathname.endsWith('/audit-logs')
        ? page([
            {
              ...change,
              actor: { id: 91, firstName: 'Webshop sync', lastName: '' },
              actorName: 'Webshop sync',
              apiKey: { id: 91, name: 'Webshop sync' },
            },
          ])
        : undefined;
    const router = await render('/audit-log');
    await seen('Webshop sync');
    await seen('API key');
    expect(document.body.querySelector('a[href="/users/91"]')).toBeNull();

    await click('Updated product');
    await click('All changes by this key');
    expect(router.state.location.search).toEqual({ actor: '91' });
  });

  it('never sends a value the backend would refuse', async () => {
    await render('/audit-log?kind=Robot&action=robot.dance&id=12&actor=x&since=2025-02-30&by=robots');
    await seen('Piet Pietersen');
    expect([...logCalls()[0]!.searchParams.keys()].sort()).toEqual(['skip', 'take']);
  });

  it('searches open and closed accounts, only once someone types', async () => {
    const router = await render('/audit-log');
    await seen('Piet Pietersen');
    expect(calls.some((url) => url.pathname.endsWith('/users'))).toBe(false);
    await typeInto(personField()!, 'Pie');
    await seen('Closed account');
    const searches = calls.filter((url) => url.pathname.endsWith('/users'));
    expect(searches.map((url) => url.searchParams.get('deleted')).sort()).toEqual(['false', 'true']);
    expect(searches.every((url) => url.searchParams.get('search') === 'Pie')).toBe(true);
    await act(async () => document.body.querySelectorAll<HTMLElement>('[role="option"]')[1]!.click());
    expect(router.state.location.search).toEqual({ actor: '8' });
    expect(personField()!.value).toBe('Piet Pietersen');

    await typeInto(personField()!, 'J');
    expect(router.state.location.search).toEqual({});
    expect(personField()!.value).toBe('J');
  });

  it('looks the person up when the page opens with one', async () => {
    await render('/audit-log?actor=8');
    await vi.waitFor(() => expect(personField()!.value).toBe('Piet Pietersen'));
  });

  it('shows the account number when the person is not found', async () => {
    await render('/audit-log?actor=12');
    await vi.waitFor(() => expect(personField()!.value).toBe('Account 12'));
  });

  it('works without access to accounts', async () => {
    const router = await render('/audit-log?actor=12', ['AuditLog']);
    await seen('Account 12');
    expect(personField()).toBeNull();
    expect(document.body.querySelector('tbody a')).toBeNull();
    await click('Updated product');
    await click('All changes by this person');
    expect(router.state.location.search).toEqual({ actor: '8' });
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-testid="audit-log-person"]')!.textContent).toBe('Piet Pietersen'),
    );
    expect(calls.every((url) => url.pathname.endsWith('/audit-logs'))).toBe(true);
  });

  it('goes to the last page when the asked page is past the end', async () => {
    respond = (url) =>
      url.pathname.endsWith('/audit-logs') && Number(url.searchParams.get('skip')) >= 64 ? page([], 64) : undefined;
    const router = await render('/audit-log?page=9');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ page: '4' }));
    await seen('Page 4 of 4 (64 total)');
  });

  it('offers a retry when the log cannot be loaded', async () => {
    let fail = true;
    respond = () => (fail ? Response.json({}, { status: 500 }) : undefined);
    await render('/audit-log');
    await seen('Could not load the audit log.');
    fail = false;
    await click('Try again');
    await seen('Piet Pietersen');
  });

  it.each([
    [403, 'no access to the audit log'],
    [503, 'maintenance'],
  ])('explains a log that answers %i', async (status, text) => {
    respond = () => Response.json({}, { status });
    await render('/audit-log');
    await vi.waitFor(() => expect(document.body.textContent!.toLowerCase()).toContain(text));
  });

  it('asks for nothing without access', async () => {
    await render('/audit-log?actor=8', ['Transfer', 'User']);
    await seen('No access to the audit log');
    expect(calls).toHaveLength(0);
  });

  it('shows the menu item only to people who may read the log', () => {
    const [item] = navItems;
    expect(item).toMatchObject({ domain: 'operations', to: '/audit-log', labelKey: 'audit-log.nav' });
    expect(item!.isAllowed({ can: () => true } as never)).toBe(true);
    expect(item!.isAllowed({ can: () => false } as never)).toBe(false);
  });
});
