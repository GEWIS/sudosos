// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type FineHandoutEventResponse,
} from '@sudosos/api';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  euros,
  fineRoundI18n,
  makeFine,
  makeRound,
  PREVIOUS_ROUND_AT,
} from '../components/fine-rounds/test-kit';
import { FinesTab } from '../components/fines/FinesTab';
import { parseDebtSearch } from '../hooks/search.pure';
import { FineRoundDetailView } from './FineRoundDetailView';
import { FineRoundWizardView } from './FineRoundWizardView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TREASURER = ['get:Fine', 'create:Fine', 'notify:Fine', 'delete:Fine', 'get:Balance'];
const NEW_ROUND_AT = '2026-03-08T12:00:00.000Z';

function makeSession(grants: readonly string[]): AuthenticationResponse {
  const payload = {
    user: { id: 1 },
    acceptedToS: 'ACCEPTED',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return {
    token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(payload))}.sig`,
    acceptedToS: 'ACCEPTED',
    user: {
      id: 1,
      firstName: 'Tess',
      lastName: 'Treasurer',
      type: 'MEMBER',
      active: true,
      deleted: false,
    },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'SudoSOS - BAC PM',
        systemDefault: false,
        permissions: grants.map((grant) => {
          const [action, entity] = grant.split(':');
          return {
            entity,
            actions: [{ action, relations: [{ relation: 'all', attributes: ['*'] }] }],
          };
        }),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

function balance(id: number, firstName: string, cents: number) {
  return {
    id,
    firstName,
    lastName: 'Berg',
    type: 'MEMBER',
    active: true,
    date: NEW_ROUND_AT,
    amount: euros(cents),
    nrFines: 0,
  };
}

function eligible(id: number, firstName: string, fineCents: number, ...cents: number[]) {
  return {
    id,
    fineAmount: euros(fineCents),
    balances: cents.map((amount) => balance(id, firstName, amount)),
  };
}

interface Call {
  method: string;
  path: string;
  url: URL;
  body: unknown;
}

type Handler = (call: Call) => Response | Promise<Response> | undefined;

const page = <T,>(records: T[]) =>
  Response.json({ _pagination: { take: 50, skip: 0, count: records.length }, records });
const failure = (status: number, code: string) =>
  Response.json({ message: code, code }, { status });
const noContent = () => new Response(null, { status: 204 });

function stubBackend(rounds: FineHandoutEventResponse[], override: Handler = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const text = await request.text();
      const call: Call = {
        method: request.method,
        path: url.pathname.replace('/api/v1', ''),
        url,
        body: text ? JSON.parse(text) : undefined,
      };
      calls.push(call);
      const overridden = await override(call);
      if (overridden) return overridden;
      if (call.path === '/fines/eligible') {
        const both = [
          eligible(11, 'Anna', 100, -700, -900),
          eligible(12, 'Bram', 400, -2499, -3000),
          eligible(13, 'Cas', 500, -6000, -6100),
        ];
        if (url.searchParams.getAll('referenceDates')[0] === PREVIOUS_ROUND_AT) return page(both);
        return page([
          ...both.map((entry) => ({ ...entry, balances: entry.balances.slice(1) })),
          eligible(14, 'Eva', 200, -1200),
          eligible(15, 'Gijs', 100, -600),
        ]);
      }
      if (call.path === '/balances/all') {
        return page([balance(14, 'Eva', 0), balance(15, 'Gijs', 850)]);
      }
      if (call.path === '/fines/notify') return noContent();
      if (call.path === '/fines/handouts' && call.method === 'GET') return page(rounds);
      if (call.path === '/fines/handouts') {
        const { userIds } = call.body as { userIds: number[] };
        const round = makeRound(
          9,
          userIds.map((id) => makeFine(id - 100, `Person ${id}`, 100)),
        );
        rounds.unshift(round);
        return Response.json(round, { status: 201 });
      }
      const round = rounds.find(({ id }) => call.path === `/fines/handouts/${id}`);
      return round ? Response.json(round) : failure(404, 'FINE_HANDOUT_EVENT_NOT_FOUND');
    }),
  );
  const writes = () =>
    calls
      .filter(({ method }) => method !== 'GET')
      .map(({ method, path, body }) => ({ call: `${method} ${path}`, body }));
  return { calls, writes };
}

let activeRoot: Root | null = null;
let container: HTMLDivElement;

async function render(path: string, grants: readonly string[] = TREASURER) {
  const session = makeSession(grants);
  setTokenInStorage(session.token);
  const root = createRootRoute({ component: Outlet });
  const route = (routePath: string, component: () => ReactNode) =>
    createRoute({ getParentRoute: () => root, path: routePath, component });
  const router = createRouter({
    routeTree: root.addChildren([
      route('/debt-and-fines', function List() {
        const search = parseDebtSearch(useSearch({ strict: false }) as Record<string, unknown>);
        return <FinesTab onSearchChange={() => {}} search={search} trail={[]} />;
      }),
      route('/debt-and-fines/fine-rounds/new', FineRoundWizardView),
      route('/debt-and-fines/fine-rounds/$handoutId', FineRoundDetailView),
      route('/users/$userId', () => <p>User page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  activeRoot = createRoot(container);
  await act(async () => {
    activeRoot!.render(
      <I18nextProvider i18n={fineRoundI18n}>
        <SudososApiProvider initialSession={session} queryClient={createSudososQueryClient()}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  return router;
}

async function waitForText(text: string) {
  await act(() => vi.waitFor(() => expect(document.body.textContent).toContain(text)));
}

async function waitFor(check: () => void) {
  await act(() => vi.waitFor(check));
}

function findButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('button')]
    .reverse()
    .find((button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name);
}

async function press(name: string) {
  const button = findButton(name);
  expect(button, name).toBeDefined();
  await act(async () => button!.click());
}

function dateInput(name: 'previous' | 'measurement' = 'previous') {
  return document.querySelector<HTMLInputElement>(`input[id$="-${name}"]`)!;
}

async function reviewRound() {
  await waitFor(() => expect(dateInput()).not.toBeNull());
  await press('Continue');
  await waitForText('Gijs Berg');
}

async function confirmRound() {
  await press('Continue');
  await press('Hand out round');
}

const pastRound = () => makeRound(5, [], { createdAt: PREVIOUS_ROUND_AT });

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(async () => {
  await act(async () => activeRoot?.unmount());
  activeRoot = null;
  container.remove();
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

describe('starting a fine round', () => {
  it('fines and warns the reviewed people since the exact time of the last round', async () => {
    const { calls, writes } = stubBackend([pastRound()]);
    const router = await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    const warned = container.querySelector('[data-testid="fine-round-warned"]')!;
    expect(warned.textContent).toContain('€8,50');
    await press('Continue');
    expect(container.textContent).toContain('Fine 3 people €10,00 in total and warn 2 people');
    await press('Hand out round');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/debt-and-fines/fine-rounds/9'),
    );

    const reviewed = calls.find(
      ({ path, url }) =>
        path === '/fines/eligible' && url.searchParams.getAll('referenceDates').length === 2,
    )!;
    expect(reviewed.url.searchParams.getAll('referenceDates')[0]).toBe(PREVIOUS_ROUND_AT);
    expect(writes()).toEqual([
      {
        call: 'POST /fines/handouts',
        body: { userIds: [11, 12, 13], referenceDate: PREVIOUS_ROUND_AT },
      },
      {
        call: 'POST /fines/notify',
        body: { userIds: [14, 15], referenceDate: expect.any(String) },
      },
    ]);
    expect(document.body.textContent).not.toContain('Leave without saving');
  });

  it('measures on the chosen moment and says what that means', async () => {
    const { calls, writes } = stubBackend([pastRound()]);
    await render('/debt-and-fines/fine-rounds/new');
    await waitFor(() => expect(dateInput()).not.toBeNull());
    const input = dateInput('measurement');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        '05/03/2026 18:00',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Continue');
    await waitForText('Gijs Berg');
    expect(container.textContent).toContain('Balance on measurement date');
    const asked = calls
      .filter(({ path }) => path === '/fines/eligible')
      .map(({ url }) => url.searchParams.getAll('referenceDates'));
    expect(asked.some((dates) => dates[1] === '2026-03-05T17:00:00.000Z')).toBe(true);
    await press('Continue');
    expect(container.textContent).toContain('and Mar 5, 2026, 18:00.');
    expect(container.textContent).toContain('The next round starts from now');
    await press('Hand out round');
    await waitFor(() => expect(writes().length).toBeGreaterThan(0));
    expect(writes()[0]!.body).toMatchObject({ referenceDate: PREVIOUS_ROUND_AT });
  });

  it('neither fines nor warns unchecked people, also after going back', async () => {
    const { writes } = stubBackend([pastRound()]);
    await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await press('Fine Bram Berg');
    await press('Warn Eva Berg');
    await press('Continue');
    expect(container.textContent).toContain('Fine 2 people €6,00 in total and warn 1 person');
    await press('Back');
    expect(findButton('Fine Bram Berg')!.getAttribute('aria-checked')).toBe('false');
    await confirmRound();
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map(({ body }) => (body as { userIds: number[] }).userIds)).toEqual([
      [11, 13],
      [15],
    ]);
  });

  it('records a round without fines', async () => {
    const { writes } = stubBackend([pastRound()], ({ path }) =>
      path === '/fines/eligible' ? page([]) : undefined,
    );
    await render('/debt-and-fines/fine-rounds/new');
    await waitFor(() => expect(dateInput()).not.toBeNull());
    await press('Continue');
    await waitForText('Nobody gets a fine.');
    await press('Continue');
    expect(container.textContent).toContain('Fine nobody and warn nobody');
    await press('Hand out round');
    await waitForText('Nobody was fined in this round.');
    expect(writes()).toEqual([
      { call: 'POST /fines/handouts', body: { userIds: [], referenceDate: PREVIOUS_ROUND_AT } },
    ]);
  });

  it('asks for a date when there is no earlier round', async () => {
    const { calls } = stubBackend([]);
    await render('/debt-and-fines/fine-rounds/new');
    await waitFor(() => expect(dateInput()).not.toBeNull());
    expect(dateInput().value).toBe('');
    await press('Continue');
    expect(container.textContent).toContain('Choose a date and time.');
    expect(calls.some(({ path }) => path === '/fines/eligible')).toBe(false);
  });

  it('keeps the review and warns nobody when the handout fails', async () => {
    const { writes } = stubBackend([pastRound()], ({ path, method }) =>
      path === '/fines/handouts' && method === 'POST'
        ? failure(500, 'INTERNAL_SERVER_ERROR')
        : undefined,
    );
    await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await confirmRound();
    await waitForText('Nothing was handed out and nobody was warned');
    expect(container.textContent).toContain('Fine 3 people €10,00 in total and warn 2 people');
    expect(findButton('Hand out round')!.disabled).toBe(false);
    expect(writes().map(({ call }) => call)).toEqual(['POST /fines/handouts']);
  });

  it('does not claim that nothing happened when the connection is lost', async () => {
    const { writes } = stubBackend([pastRound()], ({ path, method }) => {
      if (path === '/fines/handouts' && method === 'POST') throw new TypeError('Failed to fetch');
      return undefined;
    });
    const router = await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await confirmRound();
    await waitForText('It is unknown whether the round was handed out');
    expect(container.textContent).not.toContain('Nothing was handed out');
    expect(writes()).toHaveLength(1);
    const link = [...container.querySelectorAll('a')].find(
      ({ textContent }) => textContent === 'Go to fine rounds',
    )!;
    await act(async () => link.click());
    await waitFor(() => expect(router.state.location.pathname).toBe('/debt-and-fines'));
  });

  it('returns to the dates of the newest round when one was already handed out', async () => {
    const rounds = [pastRound()];
    const { writes } = stubBackend(rounds, ({ path, method }) => {
      if (path !== '/fines/handouts' || method !== 'POST') return undefined;
      rounds.unshift(makeRound(6, []));
      return failure(409, 'FINES_ALREADY_HANDED_OUT');
    });
    await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await confirmRound();
    await waitForText('A fine round was already handed out at Mar 8, 2026');
    expect(dateInput().value).toBe('08/03/2026 13:00');
    expect(writes().map(({ call }) => call)).toEqual(['POST /fines/handouts']);
  });

  it('sends one handout when the button is pressed twice', async () => {
    const { writes } = stubBackend([pastRound()]);
    await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await press('Continue');
    const button = findButton('Hand out round')!;
    await act(async () => {
      button.click();
      button.click();
    });
    await waitForText('Fine round of');
    expect(writes().filter(({ call }) => call === 'POST /fines/handouts')).toHaveLength(1);
  });

  it('asks before leaving a loaded review', async () => {
    stubBackend([pastRound()]);
    const router = await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await act(async () => {
      void router.navigate({ to: '/debt-and-fines' });
    });
    await waitForText('Leave without saving?');
    expect(router.state.location.pathname).toBe('/debt-and-fines/fine-rounds/new');
  });

  it('is closed without the grant to warn people', async () => {
    const { calls } = stubBackend([pastRound()]);
    await render('/debt-and-fines/fine-rounds/new', ['get:Fine', 'create:Fine']);
    expect(container.textContent).toContain('You cannot start a fine round');
    expect(calls).toEqual([]);
  });
});

describe('after the handout', () => {
  it('sends only the warnings again when they failed', async () => {
    let notifyFails = true;
    const { writes } = stubBackend([pastRound()], ({ path }) => {
      if (path !== '/fines/notify' || !notifyFails) return undefined;
      notifyFails = false;
      return failure(500, 'INTERNAL_SERVER_ERROR');
    });
    const router = await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await confirmRound();
    await waitForText('The warnings were not sent');
    const before = writes().length;
    await press('Send warnings again');
    await waitForText('The warnings were sent.');
    expect(findButton('Send warnings again')).toBeUndefined();
    expect(writes().slice(before)).toEqual([
      {
        call: 'POST /fines/notify',
        body: { userIds: [14, 15], referenceDate: expect.any(String) },
      },
    ]);
    expect(router.state.location.state.fineRoundOutcome?.unsentWarningIds).toEqual([]);
  });

  it('says how many people paid after the review', async () => {
    stubBackend([pastRound()], ({ path, method }) =>
      path === '/fines/handouts' && method === 'POST'
        ? Response.json(makeRound(5, [makeFine(-89, 'Anna', 100)]), { status: 201 })
        : undefined,
    );
    await render('/debt-and-fines/fine-rounds/new');
    await reviewRound();
    await confirmRound();
    await waitForText('2 people paid after your review and were not fined');
  });
});

describe('a past fine round', () => {
  const anna = makeFine(21, 'Anna', 100);
  const joep = makeFine(22, 'Joep', 200);

  it('deletes one fine and drops its row', async () => {
    const rounds = [makeRound(5, [anna, joep])];
    const { writes } = stubBackend(rounds, ({ method }) => {
      if (method !== 'DELETE') return undefined;
      rounds[0] = makeRound(5, [joep]);
      return noContent();
    });
    await render('/debt-and-fines/fine-rounds/5');
    await waitForText('Anna Berg');
    await press('Delete fine of Anna Berg');
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      'the fine of €1,00 for Anna Berg',
    );
    await press('Delete fine');
    await waitFor(() => expect(document.body.textContent).not.toContain('Anna Berg'));
    expect(container.textContent).toContain('Joep Berg');
    expect(writes().map(({ call }) => call)).toEqual(['DELETE /fines/21']);
  });

  it('keeps the fine of a closed account and says why', async () => {
    stubBackend([makeRound(5, [joep])], ({ method }) =>
      method === 'DELETE' ? failure(409, 'USER_DELETED') : undefined,
    );
    await render('/debt-and-fines/fine-rounds/5');
    await waitForText('Joep Berg');
    await press('Delete fine of Joep Berg');
    await press('Delete fine');
    await waitForText('This account is closed');
    expect(container.querySelector('[data-testid="fine-round-fines"]')!.textContent).toContain(
      'Joep Berg',
    );
  });

  it('cannot delete reported fines or their round', async () => {
    stubBackend([makeRound(5, [{ ...anna, reported: true }, joep])]);
    await render('/debt-and-fines/fine-rounds/5');
    await waitForText('Anna Berg');
    for (const name of ['Delete fine of Anna Berg', 'Delete fine round']) {
      const button = findButton(name)!;
      expect(button.disabled).toBe(true);
      expect(
        document.getElementById(button.getAttribute('aria-describedby')!)!.textContent,
      ).toContain('Cancel that report first');
    }
    expect(findButton('Delete fine of Joep Berg')!.disabled).toBe(false);
  });

  it('returns to the list after deleting the round', async () => {
    const rounds = [makeRound(6, [anna, joep]), pastRound()];
    stubBackend(rounds, ({ method }) => {
      if (method !== 'DELETE') return undefined;
      rounds.shift();
      return noContent();
    });
    const router = await render('/debt-and-fines/fine-rounds/6');
    await waitForText('Anna Berg');
    await press('Delete fine round');
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      '2 fines of €3,00 in total',
    );
    await press('Delete fine round');
    await waitFor(() => expect(router.state.location.search).toEqual({ tab: 'fines' }));
    await waitFor(() =>
      expect(container.querySelectorAll('[data-testid="fine-rounds"] tbody tr')).toHaveLength(1),
    );
  });

  it('offers no changes with read access only', async () => {
    stubBackend([makeRound(5, [anna])]);
    await render('/debt-and-fines/fine-rounds/5', ['get:Fine']);
    await waitForText('Anna Berg');
    expect(findButton('Delete fine round')).toBeUndefined();
    expect(findButton('Delete fine of Anna Berg')).toBeUndefined();
  });

  it.each([
    ['/debt-and-fines/fine-rounds/77', TREASURER, 'Fine round not found'],
    ['/debt-and-fines/fine-rounds/abc', TREASURER, 'Fine round not found'],
    ['/debt-and-fines/fine-rounds/5', ['get:Balance'], 'No access to fine rounds'],
  ])('explains why %s cannot be shown', async (path, grants, message) => {
    stubBackend([makeRound(5, [anna])]);
    await render(path, grants);
    await waitForText(message);
  });
});

describe('the fine round list', () => {
  it('only offers to start a round with every grant it needs', async () => {
    stubBackend([makeRound(5, [makeFine(21, 'Anna', 100)])]);
    await render('/debt-and-fines', ['get:Fine', 'notify:Fine']);
    await waitForText('Tess Treasurer');
    expect(container.textContent).toContain('€1,00');
    expect(container.textContent).not.toContain('Start fine round');
  });
});
