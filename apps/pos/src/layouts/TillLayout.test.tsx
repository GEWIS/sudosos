// @vitest-environment happy-dom
import {
  createSudososQueryClient,
  SudososApiProvider,
  tillPersonFrom,
  useTill,
  type AuthenticationResponse,
} from '@sudosos/api';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TillShell } from './TillLayout';

const localeModules = import.meta.glob<{ default: LocaleTree }>('../features/*/locales/*.json', {
  eager: true,
});
const i18n = createSudososI18n(collectFeatureLocales(localeModules));

const NOW = new Date('2026-12-24T12:00:00Z');
const HOUR_SECONDS = 60 * 60;

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwt(payload: object): string {
  return `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(payload))}.sig`;
}

function tillToken(posId = 5): string {
  const iat = Math.floor(NOW.getTime() / 1000);
  return jwt({
    iat,
    exp: iat + 24 * HOUR_SECONDS,
    user: { id: 50 + posId, type: 'POINT_OF_SALE', pointOfSale: { id: posId } },
    acceptedToS: 'NOT_REQUIRED',
  });
}

function annaPerson() {
  const iat = Math.floor(Date.now() / 1000);
  const response = {
    token: jwt({ iat, exp: iat + HOUR_SECONDS, user: { id: 9 } }),
    user: { id: 9, firstName: 'Anna', lastName: 'Member', type: 'MEMBER', active: true },
    organs: [],
    organBranding: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: [],
  } as unknown as AuthenticationResponse;
  return tillPersonFrom(response, Date.now());
}

function Probe() {
  const { person, enter } = useTill();
  return (
    <div>
      <span>{person ? `Signed in: ${person.user.firstName}` : 'Locked screen'}</span>
      <button onClick={() => enter(annaPerson())} type="button">
        Enter
      </button>
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;
let offline = false;
let posTheme: string | null = null;

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function mountShell(paired: boolean) {
  const client = createSudososQueryClient();
  if (paired) {
    localStorage.setItem(
      'pos_jwt_token',
      JSON.stringify({
        token: tillToken(5),
        expires: String(NOW.getTime() / 1000 + 24 * HOUR_SECONDS),
      }),
    );
  }
  const initialSession = paired
    ? ({
        token: tillToken(5),
        user: { id: 55, firstName: 'Bar', lastName: '', type: 'POINT_OF_SALE', active: true },
        organs: [],
        organBranding: [],
        acceptedToS: 'NOT_REQUIRED',
        rolesWithPermissions: [],
      } as unknown as AuthenticationResponse)
    : undefined;
  act(() => {
    root.render(
      <SudososApiProvider
        baseUrl="http://api.test"
        initialSession={initialSession}
        queryClient={client}
        tokenKey="pos_jwt_token"
      >
        <I18nextProvider i18n={i18n}>
          <TillShell>
            <Probe />
          </TillShell>
        </I18nextProvider>
      </SudososApiProvider>,
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  offline = false;
  posTheme = null;
  document.documentElement.dataset.theme = 'sudosos-red';
  localStorage.clear();

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
        'http://localhost',
      );
      if (url.pathname.endsWith('/ping')) {
        if (offline) throw new TypeError('Failed to fetch');
        return Response.json({ maintenanceMode: false });
      }
      if (url.pathname.endsWith('/authentication/till-pairing/sessions')) {
        return Response.json({
          id: 'session-1',
          code: 'K7M4PX',
          pairUrl: 'https://sudosos.test/pair?session=session-1',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        });
      }
      if (url.pathname.includes('/authentication/till-pairing/sessions/')) {
        return Response.json({ status: 'PENDING' });
      }
      if (url.pathname.endsWith('/authentication/refresh-token')) {
        return Response.json({
          token: tillToken(5),
          user: { id: 55, firstName: 'Bar', lastName: '', type: 'POINT_OF_SALE', active: true },
          organs: [],
          organBranding: [],
          acceptedToS: 'NOT_REQUIRED',
          rolesWithPermissions: [],
        });
      }
      if (url.pathname.endsWith('/points-of-sale/5')) {
        if (offline) throw new TypeError('Failed to fetch');
        return Response.json({
          id: 5,
          name: 'Bar',
          useAuthentication: true,
          theme: posTheme,
          owner: { id: 1, firstName: 'Borrelcommissie', lastName: '' },
        });
      }
      return Response.json({}, { status: 404 });
    }),
  );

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

describe('TillLayout', () => {
  it('shows the pairing code while unpaired and hides its children', async () => {
    mountShell(false);
    await flush(100);
    expect(host.textContent).toContain('K7M-4PX');
    expect(host.textContent).not.toContain('Locked screen');
  });

  it('shows its children once paired, covers a signed-in person during an outage, and locks after 30 s', async () => {
    mountShell(true);
    await flush(100);
    expect(host.textContent).toContain('Locked screen');

    act(() => {
      host.querySelector('button')?.click();
    });
    expect(host.textContent).toContain('Signed in: Anna');

    offline = true;
    await flush(15_000);
    expect(host.textContent).toContain('No connection');
    expect(host.querySelector('[inert][hidden]')?.textContent).toContain('Signed in: Anna');

    offline = false;
    await flush(10_000);
    expect(host.textContent).toContain('Signed in: Anna');

    offline = true;
    await flush(35_000);
    expect(host.textContent).toContain('No connection');

    offline = false;
    await flush(10_000);
    expect(host.textContent).toContain('Locked screen');
  });

  it('applies the point of sale organ theme and resets to sudosos-red when unknown or unpaired', async () => {
    posTheme = 'grolsch-green';
    mountShell(true);
    await flush(100);
    expect(document.documentElement.dataset.theme).toBe('grolsch-green');

    posTheme = 'ivv-navy';
    await flush(60_000);
    expect(document.documentElement.dataset.theme).toBe('ivv-navy');

    posTheme = 'unknown-theme';
    await flush(60_000);
    expect(document.documentElement.dataset.theme).toBe('sudosos-red');

    document.documentElement.dataset.theme = 'grolsch-green';
    act(() => root.unmount());
    root = createRoot(host);
    localStorage.clear();
    mountShell(false);
    await flush(100);
    expect(document.documentElement.dataset.theme).toBe('sudosos-red');
  });
});
