// @vitest-environment happy-dom
import {
  createSudososQueryClient,
  SudososApiProvider,
  tillPersonFrom,
  useLiveRoom,
  useSession,
  useTill,
  useTillWork,
  type AuthenticationResponse,
  type SessionContextValue,
  type TillContextValue,
  type TillWork,
} from '@sudosos/api';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { act, useState, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TillShell } from './TillLayout';
import type { TillWorkspaceProps } from './workspace';

const localeModules = import.meta.glob<{ default: LocaleTree }>('../features/*/locales/*.json', {
  eager: true,
});
const [homeModule] = Object.values(
  import.meta.glob<{ TillHomeView: ComponentType<{ Workspace: ComponentType<TillWorkspaceProps> }> }>(
    '../features/operator-unlock/views/TillHomeView.tsx',
    { eager: true },
  ),
);
const { TillHomeView } = homeModule!;
const i18n = createSudososI18n(collectFeatureLocales(localeModules));

const NOW = new Date('2026-12-24T12:00:00Z');
const HOUR_SECONDS = 60 * 60;

function jwt(payload: object): string {
  const encode = (value: string) => btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode('{"alg":"none"}')}.${encode(JSON.stringify(payload))}.sig`;
}

function login(userId: number, firstName: string, claims: object = {}): AuthenticationResponse {
  const iat = Math.floor(Date.now() / 1000);
  return {
    token: jwt({ iat, exp: iat + 24 * HOUR_SECONDS, user: { id: userId }, ...claims }),
    user: { id: userId, firstName, lastName: '', type: 'MEMBER', active: true },
    organs: [],
    organBranding: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: [],
  } as unknown as AuthenticationResponse;
}

const tillLogin = (posId: number) =>
  login(50 + posId, 'Till', {
    user: { id: 50 + posId, type: 'POINT_OF_SALE', pointOfSale: { id: posId } },
  });

const seen = {
  till: vi.fn<(till: TillContextValue) => void>(),
  session: vi.fn<(session: SessionContextValue) => void>(),
  props: vi.fn<(props: TillWorkspaceProps) => void>(),
  setWork: vi.fn<(setWork: (work: TillWork) => void) => void>(),
};
const till = () => seen.till.mock.lastCall![0];
const session = () => seen.session.mock.lastCall![0];
const received = () => seen.props.mock.lastCall![0];
const setWork = () => seen.setWork.mock.lastCall![0];

let host: HTMLDivElement;
let root: Root;
let selfService: boolean;
let offline: boolean;
let maintenance: boolean;
let unpaired: boolean;

function TestWorkspace(props: TillWorkspaceProps) {
  const setTillWork = useTillWork();
  const [lines, setLines] = useState(0);
  useLiveRoom(null, {});
  seen.props(props);
  seen.setWork(setTillWork);
  return (
    <section data-testid="workspace">
      <button
        onClick={() => {
          setLines(lines + 1);
          setTillWork('order');
        }}
        type="button"
      >
        Add
      </button>
      <output>{`${lines} lines`}</output>
    </section>
  );
}

function Probe() {
  seen.till(useTill());
  seen.session(useSession());
  return null;
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function start(kind: 'self-service' | 'staffed'): Promise<void> {
  selfService = kind === 'self-service';
  const initialSession = tillLogin(5);
  localStorage.setItem(
    'pos_jwt_token',
    JSON.stringify({
      token: initialSession.token,
      expires: String(NOW.getTime() / 1000 + 24 * HOUR_SECONDS),
    }),
  );
  act(() => {
    root.render(
      <SudososApiProvider
        baseUrl="http://api.test"
        initialSession={initialSession}
        queryClient={createSudososQueryClient()}
        tokenKey="pos_jwt_token"
      >
        <I18nextProvider i18n={i18n}>
          <TillShell>
            <Probe />
            <TillHomeView Workspace={TestWorkspace} />
          </TillShell>
        </I18nextProvider>
      </SudososApiProvider>,
    );
  });
  await flush(100);
}

async function signIn(userId = 9, firstName = 'Anna'): Promise<void> {
  act(() => till().enter(tillPersonFrom(login(userId, firstName), Date.now())));
  await flush();
}

const workspace = () => host.querySelector('[data-testid="workspace"]');
const isCovered = () => workspace()?.closest('[inert]') != null;
const isHidden = () => workspace()?.closest('[hidden]') != null;
const lines = () => host.querySelector('output')?.textContent;
const keypad = () => host.querySelector('[data-testid="number-field"]');
const notice = () => host.querySelector('[role="status"] h1')?.textContent;
const dialog = () => document.querySelector('[role="dialog"]');

async function addProduct(): Promise<void> {
  act(() => workspace()!.querySelector('button')!.click());
  await flush();
}

async function tapUnknownCard(): Promise<void> {
  act(() => {
    for (const key of ['n', 'f', 'c', '0', '4', 'Enter']) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    }
  });
  await flush();
}

async function goOffline(): Promise<void> {
  offline = true;
  await flush(15_000);
  expect(notice()).toBe('No connection');
}

async function comeBack(): Promise<void> {
  offline = false;
  maintenance = false;
  await flush(10_000);
  expect(notice()).toBeUndefined();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  offline = false;
  maintenance = false;
  unpaired = false;
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (offline) throw new TypeError('Failed to fetch');
    if (pathname === '/ping') return Response.json({ maintenanceMode: maintenance });
    if (pathname === '/authentication/refresh-token') return Response.json(tillLogin(5));
    if (pathname === '/authentication/nfc') {
      return Response.json({ code: 'INVALID_CREDENTIALS' }, { status: 401 });
    }
    if (pathname === '/authentication/till-pairing/sessions') {
      return Response.json({
        id: 'session-1',
        code: 'K7M4PX',
        pairUrl: 'https://sudosos.test/pair?session=session-1',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
    }
    if (pathname.startsWith('/authentication/till-pairing/sessions/')) {
      return Response.json({ status: 'PENDING' });
    }
    const posId = /^\/points-of-sale\/(\d+)$/.exec(pathname)?.[1];
    if (posId !== undefined) {
      if (unpaired) return Response.json({ code: 'INVALID_TOKEN' }, { status: 401 });
      return Response.json({
        id: Number(posId),
        name: `Till ${posId}`,
        useAuthentication: selfService,
        owner: { id: 1, firstName: 'Borrelcommissie', lastName: '' },
      });
    }
    return Response.json({}, { status: 404 });
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the workspace of a till', () => {
  it('is mounted for whoever signed in and gets the till and the person', async () => {
    await start('self-service');
    expect(keypad()).not.toBeNull();
    expect(workspace()).toBeNull();
    await signIn();
    expect(keypad()).toBeNull();
    expect(isCovered()).toBe(false);
    expect(isHidden()).toBe(false);
    expect(received().pointOfSale.name).toBe('Till 5');
    expect(received().person?.user.firstName).toBe('Anna');
  });

  it.each(['offline', 'maintenance'] as const)(
    'hides an order while the till is %s and keeps it',
    async (state) => {
      await start('staffed');
      await signIn();
      await addProduct();
      offline = state === 'offline';
      maintenance = state === 'maintenance';
      await flush(15_000);
      expect(notice()).toBe(state === 'offline' ? 'No connection' : 'SudoSOS is in maintenance');
      expect(isCovered()).toBe(true);
      expect(isHidden()).toBe(true);
      await comeBack();
      expect(isCovered()).toBe(false);
      expect(lines()).toBe('1 lines');
    },
  );

  it('is covered, not dropped, by an outage while nothing is ordered', async () => {
    await start('staffed');
    await signIn();
    const before = workspace();
    await goOffline();
    expect(isCovered()).toBe(true);
    expect(isHidden()).toBe(true);
    await comeBack();
    expect(workspace()).toBe(before);
    expect(isCovered()).toBe(false);
  });

  it('is dropped when a member is signed out behind the notice', async () => {
    await start('self-service');
    await signIn();
    await goOffline();
    expect(isCovered()).toBe(true);
    await flush(30_000);
    expect(workspace()).toBeNull();
    await comeBack();
    expect(keypad()).not.toBeNull();
  });

  it('stays on screen without a connection while a sale is being checked', async () => {
    await start('self-service');
    await signIn();
    act(() => setWork()('sale'));
    offline = true;
    await flush(45_000);
    expect(till().posSession.state).toBe('offline');
    expect(notice()).toBeUndefined();
    expect(workspace()).not.toBeNull();
    expect(isCovered()).toBe(false);
  });

  it('shows the notice when a staffed till has nobody to finish a sale without a connection', async () => {
    await start('staffed');
    await signIn();
    act(() => setWork()('sale'));
    act(() => received().requestSignIn());
    expect(keypad()).not.toBeNull();
    await goOffline();
    expect(keypad()).toBeNull();
    expect(isCovered()).toBe(true);
  });

  it('keeps a staffed order under the keypad for the next person', async () => {
    await start('staffed');
    await signIn();
    await addProduct();
    act(() => received().requestSignIn());
    expect(keypad()).not.toBeNull();
    expect(isCovered()).toBe(true);
    expect(isHidden()).toBe(true);
    expect(received().person).toBeNull();
    await signIn(10, 'Bob');
    expect(keypad()).toBeNull();
    expect(isCovered()).toBe(false);
    expect(received().person?.user.firstName).toBe('Bob');
    expect(lines()).toBe('1 lines');
  });

  it('is unmounted when a staffed till without open work loses its person', async () => {
    await start('staffed');
    await signIn();
    act(() => received().leave());
    expect(keypad()).not.toBeNull();
    expect(workspace()).toBeNull();
  });

  it('ends a self-service order with its member, and the next visit can lock again', async () => {
    await start('self-service');
    await signIn();
    await addProduct();
    act(() => setWork()('sale'));
    act(() => received().leave());
    expect(workspace()).toBeNull();
    expect(till().work).toBe('none');
    await signIn();
    expect(lines()).toBe('0 lines');
    await flush(30_000);
    expect(keypad()).not.toBeNull();
  });

  it('starts empty when the same member signs in again without a lock in between', async () => {
    await start('self-service');
    await signIn();
    await addProduct();
    await signIn();
    expect(lines()).toBe('0 lines');
    expect(till().work).toBe('none');
  });

  it('is dropped when the till loses its pairing', async () => {
    await start('staffed');
    await signIn();
    await addProduct();
    unpaired = true;
    await flush(61_000);
    expect(workspace()).toBeNull();
    expect(host.textContent).toContain('K7M-4PX');
  });

  it('is dropped when the till becomes another till', async () => {
    await start('staffed');
    await signIn();
    await addProduct();
    act(() => session().setSession(tillLogin(7)));
    await flush(100);
    expect(workspace()).toBeNull();
    expect(till().work).toBe('none');
    expect(host.textContent).toContain('Till 7');
  });

  it('keeps the kind of till, its order and its keypad until the order is empty', async () => {
    await start('staffed');
    await signIn();
    await addProduct();
    selfService = true;
    await flush(61_000);
    expect(received().pointOfSale.useAuthentication).toBe(false);
    expect(lines()).toBe('1 lines');
    act(() => received().openSettings());
    expect(dialog()?.textContent).toContain('Sign in for settings');
    act(() => received().requestSignIn());
    await tapUnknownCard();
    expect(host.textContent).toContain('then link it at a till where you sign in yourself.');
    await signIn(10, 'Bob');
    expect(lines()).toBe('1 lines');
    act(() => setWork()('none'));
    await flush();
    expect(workspace()).toBeNull();
    expect(keypad()).not.toBeNull();
  });

  it('closes an open dialog behind the keypad or a notice, and does not open it again', async () => {
    await start('staffed');
    await signIn();
    await addProduct();
    act(() => received().openSettings());
    expect(dialog()).not.toBeNull();
    act(() => received().requestSignIn());
    expect(dialog()).toBeNull();
    await signIn(10, 'Bob');
    expect(dialog()).toBeNull();
    act(() => received().openSettings());
    expect(dialog()).not.toBeNull();
    await goOffline();
    expect(dialog()).toBeNull();
    await comeBack();
    expect(dialog()).toBeNull();
  });

  it('links a card only on a self-service till', async () => {
    await start('staffed');
    await signIn();
    act(() => received().openLinkCard());
    expect(dialog()).toBeNull();
  });
});
