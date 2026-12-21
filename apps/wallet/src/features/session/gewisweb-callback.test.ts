// @vitest-environment happy-dom
import { ApiError } from '@sudosos/api';
import { clearGewiswebLogin, readGewiswebLogin, storeGewiswebLogin } from '@sudosos/auth';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWalletRouter } from '../../router';

const mocks = vi.hoisted(() => ({
  ping: vi.fn(),
  signInWithGewisweb: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  pingQueryOptions: () => ({
    queryKey: ['ping'] as const,
    queryFn: mocks.ping,
  }),
  signInWithGewisweb: mocks.signInWithGewisweb,
}));

function callbackLoaderData(router: ReturnType<typeof createWalletRouter>) {
  return router.state.matches.find((match) => match.routeId === '/public/auth/gewisweb/callback')?.loaderData;
}

beforeEach(() => {
  vi.clearAllMocks();
  clearGewiswebLogin();
  mocks.ping.mockResolvedValue({ maintenanceMode: false });
});

afterEach(() => {
  clearGewiswebLogin();
});

describe('gewiswebCallback loader', () => {
  it('preserves a backoffice next target when token exchange fails and clears pending login state', async () => {
    storeGewiswebLogin({ nonce: 'nonce-1', next: '/backoffice/?ref=1' });
    mocks.signInWithGewisweb.mockRejectedValue(new ApiError(401, 'Invalid signature'));

    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/auth/gewisweb/callback#token=bad.sig.token'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();

    expect(router.state.location.pathname).toBe('/auth/gewisweb/callback');
    expect(router.state.location.hash).toBe('');
    expect(readGewiswebLogin()).toBeNull();
    expect(callbackLoaderData(router)).toEqual({
      failure: 'gewisweb.failed',
      next: '/backoffice/?ref=1',
    });
  });

  it('preserves a backoffice next target when maintenance mode blocks the callback', async () => {
    storeGewiswebLogin({ nonce: 'nonce-2', next: '/backoffice' });
    mocks.ping.mockResolvedValue({ maintenanceMode: true });

    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/auth/gewisweb/callback#token=a.b.c'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();

    expect(readGewiswebLogin()).toBeNull();
    expect(mocks.signInWithGewisweb).not.toHaveBeenCalled();
    expect(callbackLoaderData(router)).toEqual({
      failure: 'maintenance.body',
      next: '/backoffice',
    });
  });

  it('preserves a backoffice next target when the callback arrives without a token', async () => {
    storeGewiswebLogin({ nonce: 'nonce-3', next: '/backoffice/users' });

    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/auth/gewisweb/callback'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();

    expect(readGewiswebLogin()).toBeNull();
    expect(mocks.signInWithGewisweb).not.toHaveBeenCalled();
    expect(callbackLoaderData(router)).toEqual({
      failure: 'gewisweb.failed',
      next: '/backoffice/users',
    });
  });

  it('defaults next to / when a wallet GEWIS Web login fails', async () => {
    storeGewiswebLogin({ nonce: 'nonce-4', next: '/backoffice/login' });
    mocks.signInWithGewisweb.mockRejectedValue(new ApiError(401, 'Invalid signature'));

    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/auth/gewisweb/callback#token=bad.sig.token'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();

    expect(callbackLoaderData(router)).toEqual({
      failure: 'gewisweb.failed',
      next: '/',
    });
  });
});
