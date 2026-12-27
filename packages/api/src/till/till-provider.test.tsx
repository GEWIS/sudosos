// @vitest-environment happy-dom
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emitInvalidToken } from '../auth-events';
import { getSinglePointOfSaleQueryKey } from '../generated/@tanstack/react-query.gen';
import type { AuthenticationResponse } from '../generated/types.gen';
import {
  createSudososQueryClient,
  getTokenFromStorage,
  saveHomeTill,
  SudososApiProvider,
  tillPersonFrom,
  TillProvider,
  tillUserKey,
  useOwnTills,
  useSession,
  useTill,
  useTillPerson,
  useTillWork,
  type SessionContextValue,
  type TillContextValue,
  type TillPerson,
} from '../index';

const MINUTE = 60_000;
const HOUR_SECONDS = 60 * 60;
const NOW = new Date('2026-12-24T12:00:00Z');

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwt(payload: object): string {
  return `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(payload))}.sig`;
}

function tillToken(posId = 5): string {
  const iat = NOW.getTime() / 1000;
  return jwt({
    iat,
    exp: iat + 24 * HOUR_SECONDS,
    user: { id: 50 + posId, type: 'POINT_OF_SALE', pointOfSale: { id: posId } },
    acceptedToS: 'NOT_REQUIRED',
  });
}

function login(token: string, userId: number, active = true): AuthenticationResponse {
  return {
    token,
    user: { id: userId, firstName: 'Anna', lastName: 'Test', type: 'MEMBER', active },
    organs: [{ id: 3 }],
    organBranding: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: [],
  } as unknown as AuthenticationResponse;
}

let issued = 0;

function personLogin({ userId = 9, active = true, lifetime = HOUR_SECONDS } = {}) {
  issued += 1;
  const iat = Math.floor(Date.now() / 1000);
  return login(jwt({ iat, exp: iat + lifetime, user: { id: userId }, issued }), userId, active);
}

function newPerson(input?: Parameters<typeof personLogin>[0]): TillPerson {
  return tillPersonFrom(personLogin(input), Date.now());
}

type Reply = (request: Request) => Response | Promise<Response>;

const RENEWAL = '/authentication/refresh-token';
const invalidToken: Reply = () => Response.json({ code: 'INVALID_TOKEN' }, { status: 401 });
const noNetwork: Reply = () => Promise.reject(new TypeError('Failed to fetch'));

function pointOfSale(id: number, useAuthentication: boolean): Reply {
  return () => Response.json({ id, name: `Till ${id}`, useAuthentication });
}

describe('the person at a till', () => {
  let host: HTMLElement;
  let root: Root;
  let client: QueryClient;
  let replies: Record<string, Reply>;
  let requests: Request[];
  let till: TillContextValue;
  let settings: ReturnType<typeof useTillPerson>;
  let session: SessionContextValue;
  let setWork: ReturnType<typeof useTillWork>;

  function Tills({ person }: { person: TillPerson }) {
    useOwnTills(person);
    return null;
  }

  function Probe() {
    client = useQueryClient();
    session = useSession();
    till = useTill();
    setWork = useTillWork();
    settings = useTillPerson({ lifetime: 'idle' });
    return till.person && <Tills person={till.person} />;
  }

  async function advance(milliseconds: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  async function start(kind: 'self-service' | 'staffed'): Promise<void> {
    replies['/points-of-sale/5'] = pointOfSale(5, kind === 'self-service');
    act(() => {
      root.render(
        <StrictMode>
          <SudososApiProvider
            baseUrl="http://api.test"
            initialSession={login(tillToken(), 55)}
            queryClient={createSudososQueryClient()}
            tokenKey="pos_jwt_token"
          >
            <TillProvider>
              <Probe />
            </TillProvider>
          </SudososApiProvider>
        </StrictMode>,
      );
    });
    await advance(100);
    expect(till.posSession.state).toBe('paired');
  }

  async function enter(person = newPerson()): Promise<TillPerson> {
    act(() => till.enter(person));
    await advance(0);
    expect(till.person).toEqual(person);
    return person;
  }

  function holdRenewal(): (response: Response) => void {
    let answer!: (response: Response) => void;
    replies[RENEWAL] = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    return (response) => answer(response);
  }

  const cachedFor = (userId: number) =>
    client.getQueryCache().findAll({ queryKey: tillUserKey(userId) });
  const requestsTo = (path: string) =>
    requests.filter((request) => new URL(request.url).pathname === path);
  const isFromTill = (request: Request) =>
    request.headers.get('Authorization') === `Bearer ${tillToken()}`;
  const renewalTokens = () =>
    requestsTo(RENEWAL)
      .filter((request) => !isFromTill(request))
      .map((request) => request.headers.get('Authorization'));
  const storedTillToken = () => getTokenFromStorage('pos_jwt_token')?.token;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: NOW });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
    localStorage.setItem(
      'pos_jwt_token',
      JSON.stringify({
        token: tillToken(),
        expires: String(NOW.getTime() / 1000 + 24 * HOUR_SECONDS),
      }),
    );
    requests = [];
    replies = {
      '/ping': () => Response.json({ maintenanceMode: false }),
      '/points-of-sale/7': pointOfSale(7, true),
      '/users/9/points-of-sale': () => Response.json({ _pagination: { count: 0 }, records: [] }),
      [RENEWAL]: () => Response.json(personLogin()),
    };
    vi.stubGlobal('fetch', async (request: Request) => {
      requests.push(request);
      const { pathname } = new URL(request.url);
      if (pathname === RENEWAL && isFromTill(request)) return Response.json(login(tillToken(), 55));
      const reply = replies[pathname];
      return reply ? reply(request) : Response.json({}, { status: 404 });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks infoscherm for the alcohol time at once, and again every hour', async () => {
    await start('staffed');
    expect(requestsTo('/backoffice/api.php')).toHaveLength(1);
    await advance(59 * MINUTE);
    expect(requestsTo('/backoffice/api.php')).toHaveLength(1);
    await advance(MINUTE);
    expect(requestsTo('/backoffice/api.php')).toHaveLength(2);
  });

  it('is forgotten by a self-service till after 30 seconds', async () => {
    await start('self-service');
    replies['/users/9/points-of-sale'] = () => new Promise(() => undefined);
    await enter();
    const open = requestsTo('/users/9/points-of-sale').at(-1);
    await advance(29_900);
    expect(till.person).not.toBeNull();
    expect(open!.signal.aborted).toBe(false);
    await advance(100);
    expect(till.person).toBeNull();
    expect(cachedFor(9)).toEqual([]);
    expect(open!.signal.aborted).toBe(true);
    expect(renewalTokens()).toEqual([]);
  });

  it('is forgotten when their token ends, also while they are active', async () => {
    await start('self-service');
    await enter(newPerson({ lifetime: 10 }));
    await advance(9_000);
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    await advance(1_000);
    expect(till.person).toBeNull();
  });

  it('gets a fresh 30 seconds when they sign in right after someone else', async () => {
    await start('self-service');
    await enter();
    await advance(20_000);
    const next = newPerson({ userId: 10 });
    act(() => {
      till.leave();
      till.enter(next);
    });
    await advance(29_900);
    expect(till.person).toEqual(next);
    expect(cachedFor(9)).toEqual([]);
    await advance(100);
    expect(till.person).toBeNull();
  });

  it('gets a fresh 30 seconds when the touch that ended one visit starts the next', async () => {
    await start('self-service');
    await enter();
    vi.setSystemTime(Date.now() + 40_000);
    const next = newPerson({ userId: 10 });
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
      till.enter(next);
    });
    await advance(29_900);
    expect(till.person).toEqual(next);
    await advance(100);
    expect(till.person).toBeNull();
  });

  it('is not signed out by the timer of whoever they replace', async () => {
    await start('self-service');
    await enter();
    await advance(29_900);
    const next = newPerson({ userId: 10 });
    act(() => {
      till.enter(next);
      vi.advanceTimersByTime(100);
    });
    expect(till.person).toEqual(next);
    await advance(29_800);
    expect(till.person).toEqual(next);
    await advance(200);
    expect(till.person).toBeNull();
  });

  it('keeps a staffed till open with the newest token', async () => {
    await start('staffed');
    const opener = await enter();
    const sent = [`Bearer ${opener.token}`];
    for (let half = 0; half < 4; half += 1) {
      await advance(30 * MINUTE);
      await advance(1_000);
      expect(renewalTokens()).toEqual(sent);
      expect(till.person?.token).not.toBe(sent.at(-1)!.slice('Bearer '.length));
      sent.push(`Bearer ${till.person!.token}`);
    }
    expect(storedTillToken()).toBe(tillToken());
    const cache = JSON.stringify(
      client.getQueryCache().getAll().map(({ queryKey, state }) => [queryKey, state.data]),
    );
    for (const header of sent) expect(cache).not.toContain(header.slice('Bearer '.length));
  });

  it('tries a failed renewal again every minute', async () => {
    await start('staffed');
    const opener = await enter();
    replies[RENEWAL] = () => Response.json({}, { status: 500 });
    await advance(30 * MINUTE + 1_000);
    expect(renewalTokens()).toHaveLength(1);
    await advance(MINUTE);
    expect(renewalTokens()).toHaveLength(2);
    expect(till.person).toEqual(opener);
    replies[RENEWAL] = () => Response.json(personLogin());
    await advance(MINUTE);
    expect(renewalTokens()).toHaveLength(3);
    expect(till.person?.token).not.toBe(opener.token);
    await advance(29 * MINUTE);
    expect(renewalTokens()).toHaveLength(3);
  });

  describe.each([
    ['the window gets focus', () => window.dispatchEvent(new Event('focus'))],
    [
      'the page becomes visible',
      () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    ],
    [
      'the connection returns',
      () => {
        window.dispatchEvent(new Event('offline'));
        window.dispatchEvent(new Event('online'));
      },
    ],
  ])('at a staffed till that slept, when %s', (_, wakeUp) => {
    it.each([
      ['keeps a token of 29 minutes', 29, 0],
      ['renews a token of 31 minutes once', 31, 1],
    ])('%s', async (_title, minutes, renewals) => {
      await start('staffed');
      const opener = await enter();
      vi.setSystemTime(Date.now() + minutes * MINUTE);
      act(() => {
        wakeUp();
        wakeUp();
      });
      await advance(100);
      expect(renewalTokens()).toEqual(Array(renewals).fill(`Bearer ${opener.token}`));
      expect(till.person?.token === opener.token).toBe(renewals === 0);
    });
  });

  it('sends no renewal for a self-service till that wakes up', async () => {
    await start('self-service');
    await enter(newPerson({ lifetime: 2 * HOUR_SECONDS }));
    vi.setSystemTime(Date.now() + 31 * MINUTE);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await advance(100);
    expect(renewalTokens()).toEqual([]);
  });

  it('is signed out by a rejected renewal, and the till stays paired', async () => {
    await start('staffed');
    await enter();
    replies[RENEWAL] = invalidToken;
    await advance(30 * MINUTE + 100);
    expect(till.person).toBeNull();
    expect(storedTillToken()).toBe(tillToken());
    expect(till.posSession.state).toBe('paired');
  });

  it('is signed out when any request with their token is rejected, and the till stays paired', async () => {
    await start('self-service');
    replies['/users/9/points-of-sale'] = invalidToken;
    act(() => till.enter(newPerson()));
    await advance(100);
    expect(requestsTo('/users/9/points-of-sale')).not.toEqual([]);
    expect(till.person).toBeNull();
    expect(storedTillToken()).toBe(tillToken());
    expect(till.posSession.state).toBe('paired');
  });

  it('closes a staffed till when the account is no longer active', async () => {
    await start('staffed');
    await enter();
    replies[RENEWAL] = () => Response.json(personLogin({ active: false }));
    await advance(30 * MINUTE + 100);
    expect(till.person).toBeNull();
  });

  it('is not brought back by a late renewal', async () => {
    await start('staffed');
    await enter();
    const answer = holdRenewal();
    await advance(30 * MINUTE);
    expect(renewalTokens()).toHaveLength(1);
    act(() => till.leave());
    answer(Response.json(personLogin()));
    await advance(100);
    expect(till.person).toBeNull();
    expect(requestsTo(RENEWAL)[0]!.signal.aborted).toBe(true);
    expect(cachedFor(9)).toEqual([]);
  });

  it('keeps their own token when the renewal of an earlier visit answers late', async () => {
    await start('staffed');
    await enter();
    const answer = holdRenewal();
    await advance(30 * MINUTE);
    const again = newPerson();
    act(() => {
      till.leave();
      till.enter(again);
    });
    answer(Response.json(personLogin()));
    await advance(100);
    expect(till.person).toEqual(again);
    replies[RENEWAL] = () => Response.json(personLogin());
    await advance(30 * MINUTE);
    expect(renewalTokens().at(-1)).toBe(`Bearer ${again.token}`);
    expect(renewalTokens()).toHaveLength(2);
  });

  it('sends no renewal after leaving during an outage', async () => {
    await start('staffed');
    await enter();
    replies[RENEWAL] = noNetwork;
    replies['/ping'] = noNetwork;
    await advance(31 * MINUTE + 1_000);
    expect(till.posSession.state).toBe('offline');
    expect(till.person).not.toBeNull();
    const before = renewalTokens().length;
    expect(before).toBeGreaterThan(0);
    act(() => till.leave());
    await advance(5 * MINUTE);
    expect(till.person).toBeNull();
    expect(renewalTokens()).toHaveLength(before);
    expect(cachedFor(9)).toEqual([]);
  });

  it.each(['self-service', 'staffed'] as const)(
    'is signed out when a %s till becomes the other kind',
    async (kind) => {
      await start(kind);
      await enter();
      replies['/points-of-sale/5'] = pointOfSale(5, kind === 'staffed');
      act(() => {
        void client.invalidateQueries({ queryKey: getSinglePointOfSaleQueryKey({ path: { id: 5 } }) });
      });
      await advance(100);
      expect(till.person).toBeNull();
      expect(till.posSession.state).toBe('paired');
    },
  );

  it('is signed out at once when the till becomes another till, also during a renewal', async () => {
    await start('staffed');
    await enter();
    const answer = holdRenewal();
    await advance(30 * MINUTE);
    replies['/points-of-sale/7'] = () => new Promise(() => undefined);
    act(() => {
      session.setSession(login(tillToken(7), 57));
    });
    expect(till.person).toBeNull();
    answer(Response.json(personLogin()));
    await advance(100);
    expect(till.person).toBeNull();
    expect(storedTillToken()).toBe(tillToken(7));
  });

  it.each(['online', 'offline'])('is signed out when the till loses its pairing while %s', async (network) => {
    await start('staffed');
    await enter();
    if (network === 'offline') replies['/ping'] = noNetwork;
    replies['/points-of-sale/5'] = invalidToken;
    await advance(61_000);
    if (network === 'offline') expect(till.posSession.state).toBe('offline');
    else expect(till.posSession).toEqual({ state: 'unpaired', lostPairing: true });
    expect(till.person).toBeNull();
    expect(storedTillToken()).toBeUndefined();
  });

  it.each([
    ['self-service', false],
    ['staffed', true],
  ] as const)('offline, someone at a %s till is still there after 30 seconds: %s', async (kind, stays) => {
    await start(kind);
    await enter();
    replies['/ping'] = noNetwork;
    await advance(20_000);
    expect(till.posSession.state).toBe('offline');
    expect(till.person).not.toBeNull();
    await advance(10_000);
    expect(till.person !== null).toBe(stays);
  });

  async function reloadTill(reply: Reply): Promise<void> {
    replies['/points-of-sale/5'] = reply;
    act(() => {
      void client.invalidateQueries({ queryKey: getSinglePointOfSaleQueryKey({ path: { id: 5 } }) });
    });
    await advance(100);
  }

  describe('with open work', () => {
    it('ignores a workspace that is gone, also when the next one is already there', async () => {
      const setters: ReturnType<typeof useTillWork>[] = [];
      const seen: TillContextValue['work'][] = [];
      function Workspace() {
        setters.push(useTillWork());
        seen.push(useTill().work);
        return null;
      }
      const show = (key: string) =>
        act(() => {
          root.render(
            <StrictMode>
              <SudososApiProvider
                baseUrl="http://api.test"
                queryClient={createSudososQueryClient()}
                tokenKey="pos_jwt_token"
              >
                <TillProvider>
                  <Workspace key={key} />
                </TillProvider>
              </SudososApiProvider>
            </StrictMode>,
          );
        });
      show('first');
      const fromFirst = setters.at(-1)!;
      act(() => fromFirst('order'));
      expect(seen.at(-1)).toBe('order');
      show('second');
      expect(seen.at(-1)).toBe('none');
      act(() => fromFirst('sale'));
      expect(seen.at(-1)).toBe('none');
      act(() => setters.at(-1)!('order'));
      expect(seen.at(-1)).toBe('order');
    });

    it('stays until the answer to a sale, and is then locked at once after 40 idle seconds', async () => {
      await start('self-service');
      await enter();
      act(() => setWork('sale'));
      await advance(40_000);
      expect(till.person).not.toBeNull();
      act(() => setWork('none'));
      await advance(0);
      expect(till.person).toBeNull();
    });

    it('gets 30 seconds from the last touch during a sale', async () => {
      await start('self-service');
      await enter();
      act(() => setWork('sale'));
      await advance(35_000);
      act(() => {
        window.dispatchEvent(new Event('pointerdown'));
      });
      await advance(5_000);
      act(() => setWork('order'));
      await advance(24_900);
      expect(till.person).not.toBeNull();
      await advance(100);
      expect(till.person).toBeNull();
    });

    it('is still locked after 30 idle seconds with only an order', async () => {
      await start('self-service');
      await enter();
      act(() => setWork('order'));
      await advance(30_000);
      expect(till.person).toBeNull();
    });

    it('is forgotten when their token ends during a sale', async () => {
      await start('self-service');
      await enter(newPerson({ lifetime: 40 }));
      act(() => setWork('sale'));
      await advance(39_900);
      expect(till.person).not.toBeNull();
      await advance(100);
      expect(till.person).toBeNull();
    });

    it('is signed out when their token is rejected during a sale', async () => {
      await start('staffed');
      await enter();
      act(() => setWork('sale'));
      replies[RENEWAL] = invalidToken;
      await advance(30 * MINUTE + 100);
      expect(till.person).toBeNull();
    });

    it.each([
      ['self-service', 'order'],
      ['self-service', 'sale'],
      ['staffed', 'order'],
      ['staffed', 'sale'],
    ] as const)('a %s till becomes the other kind only after the %s', async (kind, work) => {
      await start(kind);
      await enter();
      act(() => setWork(work));
      const before = till.pointOfSale;
      await reloadTill(pointOfSale(5, kind === 'staffed'));
      expect(till.person).not.toBeNull();
      expect(till.pointOfSale).toBe(before);
      act(() => setWork('none'));
      await advance(0);
      expect(till.person).toBeNull();
      expect(till.pointOfSale?.useAuthentication).toBe(kind === 'staffed');
    });

    it('sees new products of the same kind of till during an order', async () => {
      await start('staffed');
      await enter();
      act(() => setWork('order'));
      await reloadTill(() =>
        Response.json({ id: 5, name: 'Renamed', useAuthentication: false }),
      );
      expect(till.pointOfSale?.name).toBe('Renamed');
      expect(till.person).not.toBeNull();
    });

    it.each(['order', 'sale'] as const)('a change of till never waits for the %s', async (work) => {
      await start('staffed');
      await enter();
      act(() => setWork(work));
      replies['/points-of-sale/7'] = () => new Promise(() => undefined);
      act(() => {
        session.setSession(login(tillToken(7), 57));
      });
      expect(till.person).toBeNull();
      expect(till.pointOfSale).toBeNull();
    });

    it.each(['order', 'sale'] as const)('losing the pairing never waits for the %s', async (work) => {
      await start('staffed');
      await enter();
      act(() => setWork(work));
      await reloadTill(invalidToken);
      expect(till.person).toBeNull();
      expect(till.pointOfSale).toBeNull();
    });
  });

  it('keeps the last point of sale during an outage', async () => {
    await start('staffed');
    const { pointOfSale: loaded } = till;
    expect(loaded?.name).toBe('Till 5');
    replies['/ping'] = noNetwork;
    await advance(20_000);
    expect(till.posSession.state).toBe('offline');
    expect(till.pointOfSale).toBe(loaded);
  });

  it('gives every sign-in its own visit', async () => {
    await start('self-service');
    expect(till.visitId).toBeNull();
    await enter();
    const first = till.visitId;
    await enter();
    expect(first).not.toBeNull();
    expect(till.visitId).not.toBe(first);
  });

  it('is signed out when the till is unpaired on purpose, which is not a lost pairing', async () => {
    await start('self-service');
    await enter();
    act(() => till.unpair());
    expect(till.posSession).toEqual({ state: 'unpaired', lostPairing: false });
    expect(till.person).toBeNull();
    expect(storedTillToken()).toBeUndefined();
  });

  it('keeps a staffed till open while the same person comes and goes in Settings', async () => {
    await start('staffed');
    await enter();
    const answer = holdRenewal();
    await advance(30 * MINUTE);
    const inSettings = newPerson();
    act(() => settings.enter(inSettings));
    await advance(29_900);
    expect(settings.person).toEqual(inSettings);
    await advance(100);
    expect(settings.person).toBeNull();
    const renewed = personLogin();
    answer(Response.json(renewed));
    await advance(100);
    expect(till.person?.token).toBe(renewed.token);
    replies[RENEWAL] = () => Response.json(personLogin());
    await advance(30 * MINUTE);
    expect(renewalTokens().at(-1)).toBe(`Bearer ${renewed.token}`);
    expect(renewalTokens()).toHaveLength(2);
  });

  it('keeps Settings open when the token of whoever opened the till is rejected', async () => {
    await start('staffed');
    await enter();
    await advance(29 * MINUTE + 50_000);
    const inSettings = newPerson();
    act(() => settings.enter(inSettings));
    replies[RENEWAL] = invalidToken;
    await advance(11_000);
    expect(till.person).toBeNull();
    expect(settings.person).toEqual(inSettings);
  });

  it('leaves nothing behind when the till is unmounted', async () => {
    await start('staffed');
    await enter();
    const answer = holdRenewal();
    await advance(30 * MINUTE);
    act(() => root.render(null));
    answer(Response.json(personLogin()));
    await advance(100);
    expect(cachedFor(9)).toEqual([]);
    expect(requestsTo(RENEWAL)[0]!.signal.aborted).toBe(true);
    await advance(60 * MINUTE);
    expect(renewalTokens()).toHaveLength(1);
  });

  it('keeps a parting message until cleared or the next person signs in', async () => {
    await start('self-service');
    await enter();
    act(() => till.leave('unconfirmed'));
    expect(till.person).toBeNull();
    expect(till.parting).toBe('unconfirmed');
    act(() => till.clearParting());
    expect(till.parting).toBeNull();
    await enter();
    act(() => till.leave('terms'));
    expect(till.parting).toBe('terms');
    await enter();
    expect(till.parting).toBeNull();
  });

  it('sets an unconfirmed parting message when a self-service token is rejected during a sale', async () => {
    await start('self-service');
    const person = await enter();
    act(() => setWork('sale'));
    act(() => emitInvalidToken(person.token));
    expect(till.person).toBeNull();
    expect(till.parting).toBe('unconfirmed');
  });

  it('sets no parting message when a self-service token is rejected outside a sale', async () => {
    await start('self-service');
    const person = await enter();
    act(() => setWork('order'));
    act(() => emitInvalidToken(person.token));
    expect(till.person).toBeNull();
    expect(till.parting).toBeNull();
  });

  it('sets no parting message when a staffed token is rejected during a sale', async () => {
    await start('staffed');
    const cashier = await enter();
    act(() => setWork('sale'));
    act(() => emitInvalidToken(cashier.token));
    expect(till.person).toBeNull();
    expect(till.parting).toBeNull();
  });
});

it('needs a TillProvider', () => {
  const host = document.createElement('div');
  const root = createRoot(host, { onUncaughtError: () => undefined });
  function Lost() {
    useTill();
    return null;
  }
  function LostWork() {
    useTillWork();
    return null;
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  expect(() => act(() => root.render(<Lost />))).toThrow('TillProvider');
  expect(() => act(() => root.render(<LostWork />))).toThrow('TillProvider');
  vi.unstubAllGlobals();
});

describe('home till', () => {
  const EVENING_CET = new Date('2026-12-24T23:00:00+01:00');
  let host: HTMLElement;
  let root: Root;
  let client: QueryClient;
  let replies: Record<string, Reply>;
  let till: TillContextValue;
  let session: SessionContextValue;
  let setWork: ReturnType<typeof useTillWork>;
  let tokenIssue: number;

  function makeTillToken(posId: number, lifetimeHours = 48): string {
    tokenIssue += 1;
    const iat = Math.floor(Date.now() / 1000);
    return jwt({
      iat,
      exp: iat + lifetimeHours * HOUR_SECONDS,
      user: { id: 50 + posId, type: 'POINT_OF_SALE', pointOfSale: { id: posId } },
      acceptedToS: 'NOT_REQUIRED',
      issue: tokenIssue,
    });
  }

  function tillAuth(token: string, posId: number): AuthenticationResponse {
    return {
      token,
      user: {
        id: 50 + posId,
        firstName: posId === 5 ? 'Bar' : 'Borrel',
        lastName: '',
        type: 'POINT_OF_SALE',
        active: true,
        deleted: false,
        canGoIntoDebt: false,
      },
      organs: [],
      organBranding: [],
      acceptedToS: 'NOT_REQUIRED',
      rolesWithPermissions: [],
    };
  }

  function storeActiveToken(token: string): void {
    const payload = JSON.parse(atob(token.split('.')[1]!)) as { exp: number };
    localStorage.setItem('pos_jwt_token', JSON.stringify({ token, expires: String(payload.exp) }));
  }

  function Probe() {
    client = useQueryClient();
    session = useSession();
    till = useTill();
    setWork = useTillWork();
    return null;
  }

  async function advance(milliseconds: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  async function mount(initialPosId: number, initialToken: string): Promise<void> {
    storeActiveToken(initialToken);
    act(() => {
      root.render(
        <StrictMode>
          <SudososApiProvider
            baseUrl="http://api.test"
            initialSession={tillAuth(initialToken, initialPosId)}
            queryClient={createSudososQueryClient()}
            tokenKey="pos_jwt_token"
          >
            <TillProvider>
              <Probe />
            </TillProvider>
          </SudososApiProvider>
        </StrictMode>,
      );
    });
    await advance(100);
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: EVENING_CET });
    tokenIssue = 0;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    replies = {
      '/ping': () => Response.json({ maintenanceMode: false }),
      '/points-of-sale/5': () => Response.json({ id: 5, name: 'Bar', useAuthentication: true }),
      '/points-of-sale/7': () => Response.json({ id: 7, name: 'Borrel', useAuthentication: false }),
      [RENEWAL]: (request) => {
        const bearer = request.headers.get('Authorization')?.slice('Bearer '.length) ?? '';
        const payload = JSON.parse(atob(bearer.split('.')[1]!)) as {
          user?: { id?: number; pointOfSale?: { id?: number } };
        };
        const posId = payload.user?.pointOfSale?.id;
        if (posId !== undefined) {
          return Response.json(tillAuth(makeTillToken(posId), posId));
        }
        return Response.json(personLogin());
      },
    };
    vi.stubGlobal('fetch', async (request: Request) => {
      const { pathname } = new URL(request.url);
      const reply = replies[pathname];
      return reply ? reply(request) : Response.json({}, { status: 404 });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sets, clears, and returns to the home till while signing out an open staffed cashier', async () => {
    const barToken = makeTillToken(5);
    await mount(5, barToken);
    expect(till.pointOfSale?.name).toBe('Bar');
    expect(till.homeTill).toBeNull();

    let saved = false;
    act(() => {
      saved = till.setCurrentAsHomeTill();
    });
    expect(saved).toBe(true);
    expect(till.homeTill).toMatchObject({
      id: 5,
      name: 'Bar',
      isActive: true,
      nextResetAtMs: null,
    });

    const borrelToken = makeTillToken(7);
    act(() => {
      session.setSession(tillAuth(borrelToken, 7));
    });
    await advance(100);
    expect(till.pointOfSale?.name).toBe('Borrel');
    expect(till.homeTill?.isActive).toBe(false);
    expect(till.homeTill?.nextResetAtMs).toBe(Date.parse('2026-12-25T05:00:00+01:00'));

    const cashier = newPerson();
    act(() => till.enter(cashier));
    await advance(0);
    expect(till.person).toEqual(cashier);

    let returned = false;
    await act(async () => {
      returned = await till.returnToHomeTill();
    });
    await advance(100);

    expect(returned).toBe(true);
    expect(till.person).toBeNull();
    expect(till.pointOfSale?.id).toBe(5);
    expect(till.homeTill).toMatchObject({
      id: 5,
      name: 'Bar',
      isActive: true,
      nextResetAtMs: null,
    });
    const refreshedToken = getTokenFromStorage('pos_jwt_token')?.token;
    expect(refreshedToken).toBeDefined();
    expect(refreshedToken).not.toBe(barToken);
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(refreshedToken);

    act(() => till.clearHomeTill());
    expect(till.homeTill).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
  });

  it('falls back to the stored home token when refresh fails with a 500 error', async () => {
    const barToken = makeTillToken(5);
    await mount(5, barToken);
    act(() => {
      till.setCurrentAsHomeTill();
      session.setSession(tillAuth(makeTillToken(7), 7));
    });
    await advance(100);
    expect(till.pointOfSale?.id).toBe(7);

    replies[RENEWAL] = () => Response.json({ message: 'Server error' }, { status: 500 });
    let returned = false;
    await act(async () => {
      returned = await till.returnToHomeTill();
    });
    await advance(100);

    expect(returned).toBe(true);
    expect(till.pointOfSale?.id).toBe(5);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(barToken);
    expect(till.homeTill?.isActive).toBe(true);
  });

  it('returns automatically at 05:00 Europe/Amsterdam and signs out the open cashier', async () => {
    vi.setSystemTime(new Date('2026-12-25T03:58:00Z'));
    await mount(5, makeTillToken(5));
    act(() => {
      till.setCurrentAsHomeTill();
      session.setSession(tillAuth(makeTillToken(7), 7));
    });
    await advance(100);
    act(() => till.enter(newPerson()));
    await advance(0);
    expect(till.pointOfSale?.id).toBe(7);
    expect(till.person).not.toBeNull();
    expect(till.homeTill?.nextResetAtMs).toBe(Date.parse('2026-12-25T05:00:00+01:00'));

    await advance(MINUTE);
    expect(till.pointOfSale?.id).toBe(7);
    expect(till.person).not.toBeNull();

    await advance(MINUTE + 200);
    expect(till.pointOfSale?.id).toBe(5);
    expect(till.person).toBeNull();
    expect(till.homeTill?.isActive).toBe(true);
  });

  it('waits until a sale finishes before returning at 05:00 Europe/Amsterdam', async () => {
    vi.setSystemTime(new Date('2026-12-25T03:58:00Z'));
    await mount(5, makeTillToken(5));
    act(() => {
      till.setCurrentAsHomeTill();
      session.setSession(tillAuth(makeTillToken(7), 7));
    });
    await advance(100);
    act(() => {
      till.enter(newPerson());
      setWork('sale');
    });
    await advance(0);

    await advance(2 * MINUTE + 500);
    expect(till.pointOfSale?.id).toBe(7);
    expect(till.person).not.toBeNull();
    expect(till.homeTill?.isActive).toBe(false);

    await act(async () => {
      setWork('none');
    });
    await advance(100);
    expect(till.pointOfSale?.id).toBe(5);
    expect(till.person).toBeNull();
    expect(till.homeTill?.isActive).toBe(true);
  });

  it('does not cut off a sale that starts while the 05:00 return is still loading', async () => {
    vi.setSystemTime(new Date('2026-12-25T03:58:00Z'));
    await mount(5, makeTillToken(5));
    act(() => {
      till.setCurrentAsHomeTill();
      session.setSession(tillAuth(makeTillToken(7), 7));
    });
    await advance(100);
    act(() => till.enter(newPerson()));
    await advance(0);

    const answers: (() => void)[] = [];
    replies[RENEWAL] = () =>
      new Promise<Response>((resolve) => {
        answers.push(() => resolve(Response.json(tillAuth(makeTillToken(5), 5))));
      });
    await advance(2 * MINUTE + 200);
    expect(answers).not.toHaveLength(0);
    act(() => setWork('sale'));
    answers.forEach((answer) => answer());
    await advance(100);
    expect(till.pointOfSale?.id).toBe(7);
    expect(till.person).not.toBeNull();

    replies[RENEWAL] = () => Response.json(tillAuth(makeTillToken(5), 5));
    await act(async () => {
      setWork('none');
    });
    await advance(100);
    expect(till.pointOfSale?.id).toBe(5);
    expect(till.person).toBeNull();
  });

  it('returns automatically on startup when ?home=1 is present and scrubs it from the URL', async () => {
    const barToken = makeTillToken(5);
    const borrelToken = makeTillToken(7);
    saveHomeTill(barToken, 'Bar');
    window.history.replaceState(null, '', '/checkout?tab=drinks&home=1#top');

    await mount(7, borrelToken);

    expect(window.location.pathname).toBe('/checkout');
    expect(window.location.search).toBe('?tab=drinks');
    expect(window.location.hash).toBe('#top');
    expect(till.pointOfSale?.id).toBe(5);
    expect(till.homeTill?.isActive).toBe(true);
  });

  it('clears the home till on explicit unpair()', async () => {
    await mount(5, makeTillToken(5));
    act(() => {
      till.setCurrentAsHomeTill();
    });
    expect(till.homeTill?.id).toBe(5);

    act(() => till.unpair());
    expect(till.homeTill).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
    expect(till.posSession).toEqual({ state: 'unpaired', lostPairing: false });
  });

  it('clears a revoked home till on 401 and keeps the active till intact', async () => {
    const barToken = makeTillToken(5);
    const borrelToken = makeTillToken(7);
    await mount(5, barToken);
    act(() => {
      till.setCurrentAsHomeTill();
      session.setSession(tillAuth(borrelToken, 7));
    });
    await advance(100);
    const cashier = newPerson();
    act(() => till.enter(cashier));
    await advance(0);

    replies[RENEWAL] = invalidToken;
    let returned = true;
    await act(async () => {
      returned = await till.returnToHomeTill();
    });
    await advance(100);

    expect(returned).toBe(false);
    expect(till.homeTill).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
    expect(till.pointOfSale?.id).toBe(7);
    expect(till.posSession.state).toBe('paired');
    expect(till.person).toEqual(cashier);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(borrelToken);
  });

  it('syncs a renamed home till and renewed home till token', async () => {
    const initial = makeTillToken(5, 48);
    await mount(5, initial);
    act(() => {
      till.setCurrentAsHomeTill();
    });
    expect(till.homeTill?.name).toBe('Bar');

    replies['/points-of-sale/5'] = () =>
      Response.json({ id: 5, name: 'GEWIS Bar', useAuthentication: true });
    act(() => {
      void client.invalidateQueries({ queryKey: getSinglePointOfSaleQueryKey({ path: { id: 5 } }) });
    });
    await advance(100);
    expect(till.homeTill?.name).toBe('GEWIS Bar');

    act(() => {
      void client.invalidateQueries({ queryKey: ['pos-session', 'renew'] });
    });
    await advance(100);
    const renewed = getTokenFromStorage('pos_jwt_token')?.token;
    expect(renewed).not.toBe(initial);
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(renewed);
  });

  it('handles setCurrentAsHomeTill when unpaired, before POS loads, or when storage throws', async () => {
    act(() => {
      root.render(
        <StrictMode>
          <SudososApiProvider
            baseUrl="http://api.test"
            queryClient={createSudososQueryClient()}
            tokenKey="pos_jwt_token"
          >
            <TillProvider>
              <Probe />
            </TillProvider>
          </SudososApiProvider>
        </StrictMode>,
      );
    });
    await advance(100);

    let saved = true;
    act(() => {
      saved = till.setCurrentAsHomeTill();
    });
    expect(saved).toBe(false);

    const barToken = makeTillToken(5);
    replies['/points-of-sale/5'] = () => new Promise(() => undefined);
    await mount(5, barToken);
    expect(till.pointOfSale).toBeNull();

    act(() => {
      saved = till.setCurrentAsHomeTill();
    });
    expect(saved).toBe(true);
    expect(till.homeTill?.name).toBe('Till 5');

    const originalStorage = globalThis.localStorage;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => originalStorage.getItem(key),
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: (key: string) => originalStorage.removeItem(key),
    });
    try {
      act(() => {
        saved = till.setCurrentAsHomeTill();
      });
      expect(saved).toBe(false);
    } finally {
      vi.stubGlobal('localStorage', originalStorage);
    }
  });

  it('handles returnToHomeTill when missing, already active, concurrent, or cleared mid-flight', async () => {
    const barToken = makeTillToken(5);
    await mount(5, barToken);

    let returned = true;
    await act(async () => {
      returned = await till.returnToHomeTill();
    });
    expect(returned).toBe(false);

    act(() => {
      till.setCurrentAsHomeTill();
    });
    await act(async () => {
      returned = await till.returnToHomeTill();
    });
    expect(returned).toBe(true);

    act(() => {
      session.setSession(tillAuth(makeTillToken(7), 7));
    });
    await advance(100);

    let resolveRefresh!: (response: Response) => void;
    replies[RENEWAL] = () =>
      new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });

    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = till.returnToHomeTill();
      second = till.returnToHomeTill();
    });
    expect(second).toBe(first);
    await advance(0);

    act(() => till.clearHomeTill());
    resolveRefresh(Response.json(tillAuth(makeTillToken(5), 5)));
    await act(async () => {
      returned = await first;
    });
    expect(returned).toBe(false);
    expect(till.pointOfSale?.id).toBe(7);

    saveHomeTill(barToken, 'Bar');
    replies[RENEWAL] = () =>
      new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
    act(() => {
      first = till.returnToHomeTill();
    });
    await advance(0);
    act(() => till.clearHomeTill());
    resolveRefresh(Response.json({ message: 'Server error' }, { status: 500 }));
    await act(async () => {
      returned = await first;
    });
    expect(returned).toBe(false);

    const freshHome = makeTillToken(5);
    saveHomeTill(barToken, 'Bar');
    replies[RENEWAL] = () =>
      new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
    act(() => {
      first = till.returnToHomeTill();
    });
    await advance(0);
    saveHomeTill(freshHome, 'Bar');
    resolveRefresh(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }));
    await act(async () => {
      returned = await first;
    });
    expect(returned).toBe(false);
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(freshHome);
  });

  it('builds a complete fallback session when refresh fails for a minimal POS token with organs', async () => {
    const iat = Math.floor(Date.now() / 1000);
    const minimalToken = jwt({
      iat,
      exp: iat + 48 * HOUR_SECONDS,
      user: { pointOfSale: { id: 5 } },
      organs: [
        { id: 1 },
        { id: 2, firstName: 'GEWIS', lastName: 'Bar', active: false, deleted: true, type: 'ORGAN' },
      ],
    });
    saveHomeTill(minimalToken, 'Bar');
    await mount(7, makeTillToken(7));

    replies[RENEWAL] = () => Response.json({ message: 'Server error' }, { status: 500 });
    let returned = false;
    await act(async () => {
      returned = await till.returnToHomeTill();
    });
    await advance(100);

    expect(returned).toBe(true);
    expect(till.pointOfSale?.id).toBe(5);
    expect(session.user?.id).toBe(0);
    expect(session.user?.type).toBe('POINT_OF_SALE');
    expect(session.organs).toHaveLength(2);
    expect(session.acceptedToS).toBe('NOT_REQUIRED');
  });

  it('shows stored home till without a reset timer when unpaired and falls back when active storage is absent', async () => {
    const barToken = makeTillToken(5, 48);
    saveHomeTill(barToken, 'Bar');
    act(() => {
      root.render(
        <StrictMode>
          <SudososApiProvider
            baseUrl="http://api.test"
            queryClient={createSudososQueryClient()}
            tokenKey="pos_jwt_token"
          >
            <TillProvider>
              <Probe />
            </TillProvider>
          </SudososApiProvider>
        </StrictMode>,
      );
    });
    await advance(100);
    expect(till.homeTill).toMatchObject({
      id: 5,
      name: 'Bar',
      isActive: false,
      nextResetAtMs: null,
    });

    act(() => {
      root.render(null);
    });
    await mount(5, barToken);
    replies['/points-of-sale/5'] = () => {
      localStorage.removeItem('pos_jwt_token');
      return Response.json({ id: 5, name: 'Bar Renamed', useAuthentication: true });
    };
    act(() => {
      void client.invalidateQueries({ queryKey: getSinglePointOfSaleQueryKey({ path: { id: 5 } }) });
    });
    await advance(100);
    expect(till.homeTill?.name).toBe('Bar Renamed');
    expect(till.homeTill?.isActive).toBe(true);
  });

  it('renews, retries after failure, and revokes an overridden home till in the background', async () => {
    const barToken = makeTillToken(5, 24);
    await mount(5, barToken);
    act(() => {
      till.setCurrentAsHomeTill();
      session.setSession(tillAuth(makeTillToken(7, 48), 7));
    });
    await advance(100);
    expect(till.homeTill?.isActive).toBe(false);

    const renewed = makeTillToken(5, 72);
    replies[RENEWAL] = () => Response.json(tillAuth(renewed, 5));
    act(() => {
      void client.invalidateQueries({ queryKey: ['pos-session', 'home-till-renew', 5] });
    });
    await advance(100);
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(renewed);

    let failedCalls = 0;
    replies[RENEWAL] = () => {
      failedCalls += 1;
      return Response.json({ message: 'Server error' }, { status: 500 });
    };
    act(() => {
      void client.invalidateQueries({ queryKey: ['pos-session', 'home-till-renew', 5] });
    });
    await advance(100);
    expect(failedCalls).toBe(1);
    expect(till.homeTill?.id).toBe(5);

    const afterRetry = makeTillToken(5, 96);
    replies[RENEWAL] = () => Response.json(tillAuth(afterRetry, 5));
    await advance(MINUTE + 200);
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(afterRetry);

    replies[RENEWAL] = invalidToken;
    act(() => {
      void client.invalidateQueries({ queryKey: ['pos-session', 'home-till-renew', 5] });
    });
    await advance(100);
    expect(till.homeTill).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
  });
});
