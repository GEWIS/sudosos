// @vitest-environment happy-dom
import {
  createSudososQueryClient,
  getTokenFromStorage,
  pingQueryOptions,
  setTokenInStorage,
  SudososApiProvider,
  useSession,
  type AuthenticationResponse,
  type SessionContextValue,
} from '@sudosos/api';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const toBase64Url = (value: string) => btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (payload: Record<string, unknown>) =>
  `${toBase64Url('{"alg":"none"}')}.${toBase64Url(JSON.stringify(payload))}.sig`;
const exp = () => Math.floor(Date.now() / 1000) + 3600;

function signedIn(id: number, extensiveDataProcessing: boolean, permissionEntity = 'Balance'): AuthenticationResponse {
  return {
    token: jwt({ exp: exp() + id, user: { id, extensiveDataProcessing }, acceptedToS: 'ACCEPTED', nonce: Math.random() }),
    user: { id, firstName: 'Anna', lastName: 'Jansen', type: 'MEMBER', active: true, extensiveDataProcessing },
    roles: [],
    organs: [],
    organBranding: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: [
      {
        id: 1,
        name: 'User',
        systemDefault: true,
        permissions: [
          { entity: permissionEntity, actions: [{ action: 'get', relations: [{ relation: 'own', attributes: ['*'] }] }] },
        ],
      },
    ],
  } as unknown as AuthenticationResponse;
}

const privateKey = ['balances', 7];
const publicKey = pingQueryOptions().queryKey;
let host: HTMLDivElement;
let root: Root;
const sessionRef: { current: SessionContextValue | null } = { current: null };

function Probe({ onRender }: { onRender: (value: SessionContextValue) => void }) {
  onRender(useSession());
  return null;
}

function remember(value: SessionContextValue) {
  sessionRef.current = value;
}

function renderSession(initialSession: AuthenticationResponse | null) {
  const client = createSudososQueryClient();
  client.setQueryData(privateKey, { amount: 1234 });
  client.setQueryData(publicKey, { maintenanceMode: false });
  act(() =>
    root.render(
      <SudososApiProvider baseUrl="http://api.test" initialSession={initialSession} queryClient={client}>
        <Probe onRender={remember} />
      </SudososApiProvider>,
    ),
  );
  return client;
}

function update(response: AuthenticationResponse) {
  act(() => {
    sessionRef.current?.updateSessionClaims(response);
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  sessionRef.current = null;
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('keeps the cache for the same user and applies the new claims, token and permissions', () => {
  const before = signedIn(7, true);
  setTokenInStorage(before.token);
  const client = renderSession(before);
  expect(sessionRef.current?.user?.extensiveDataProcessing).toBe(true);

  const fresh = signedIn(7, false, 'Transaction');
  update(fresh);

  expect(client.getQueryData(privateKey)).toEqual({ amount: 1234 });
  expect(sessionRef.current?.token).toBe(fresh.token);
  expect(sessionRef.current?.user).toMatchObject({ id: 7, extensiveDataProcessing: false });
  expect(sessionRef.current?.permissions).toEqual([
    { action: 'get', relation: 'own', resource: 'Transaction', attributes: ['*'] },
  ]);
  expect(sessionRef.current?.status).toBe('authenticated');
  expect(getTokenFromStorage()?.token).toBe(fresh.token);
});

it('falls back to a full session change for another user, clearing the private cache', () => {
  const before = signedIn(7, true);
  setTokenInStorage(before.token);
  const client = renderSession(before);

  const other = signedIn(8, false);
  update(other);

  expect(client.getQueryData(privateKey)).toBeUndefined();
  expect(client.getQueryData(publicKey)).toEqual({ maintenanceMode: false });
  expect(sessionRef.current?.user?.id).toBe(8);
  expect(sessionRef.current?.token).toBe(other.token);
  expect(getTokenFromStorage()?.token).toBe(other.token);
});

it('falls back to a full session change when nobody is signed in, clearing the private cache', () => {
  const client = renderSession(null);
  expect(sessionRef.current?.user).toBeNull();

  const fresh = signedIn(7, false);
  update(fresh);

  expect(client.getQueryData(privateKey)).toBeUndefined();
  expect(sessionRef.current?.user).toMatchObject({ id: 7, extensiveDataProcessing: false });
  expect(getTokenFromStorage()?.token).toBe(fresh.token);
});
