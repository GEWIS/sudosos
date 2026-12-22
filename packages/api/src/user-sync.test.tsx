// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from './client-setup';
import {
  fetchUserSyncPreview,
  useUserSyncPreview,
  userSyncRequestForSource,
  type UserSyncPreviewHook,
} from './domains/user-sync';
import { ApiError } from './http';

const calls: Array<{ url: string; method: string }> = [];

const PREVIEW = {
  users: {
    passed: [{ id: 1, firstName: 'Ada', lastName: 'Lovelace', type: 'MEMBER' as const }],
    failed: [{ id: 2, firstName: 'Expired', lastName: 'Member', type: 'MEMBER' as const }],
    skipped: [{ id: 3, firstName: 'Organ', lastName: '', type: 'ORGAN' as const }],
  },
};

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      calls.push({ url: request.url, method: request.method });
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
}

beforeEach(() => {
  calls.length = 0;
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('user sync API domain', () => {
  it('omits service for all sources and sends one service when selected', async () => {
    respond(200, PREVIEW);
    await fetchUserSyncPreview('ALL');
    expect(calls[0]!.method).toBe('GET');
    expect(new URL(calls[0]!.url).pathname).toBe('/sync/users');
    expect(new URL(calls[0]!.url).search).toBe('');

    respond(200, PREVIEW);
    await fetchUserSyncPreview('LDAP');
    expect(new URL(calls[1]!.url).searchParams.get('service')).toBe('LDAP');

    respond(200, PREVIEW);
    await fetchUserSyncPreview('GEWISDB');
    expect(new URL(calls[2]!.url).searchParams.get('service')).toBe('GEWISDB');

    expect(userSyncRequestForSource('ALL')).toEqual({});
    expect(userSyncRequestForSource('GEWISDB')).toEqual({ query: { service: ['GEWISDB'] } });
  });

  it('validates the response shape and rejects malformed payloads', async () => {
    respond(200, PREVIEW);
    await expect(fetchUserSyncPreview()).resolves.toEqual(PREVIEW);

    respond(200, { users: { passed: [{ id: 'x', firstName: 'A', lastName: 'B', type: 'MEMBER' }] } });
    await expect(fetchUserSyncPreview()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: 'Invalid user sync preview response.',
    });

    respond(200, { users: { passed: [], failed: [], skipped: [{ id: 1, firstName: '', lastName: '', type: 'UNKNOWN' }] } });
    await expect(fetchUserSyncPreview()).rejects.toMatchObject({ status: 0 });
  });

  it('keeps server error messages and statuses', async () => {
    respond(400, { code: 'NO_SYNC_SERVICES', message: 'No sync services are available.' });
    await expect(fetchUserSyncPreview('LDAP')).rejects.toMatchObject({
      status: 400,
      message: 'No sync services are available.',
    });

    respond(503, { code: 'SYNC_SOURCE_UNAVAILABLE', message: 'GEWISDB is not ready for syncing' });
    await expect(fetchUserSyncPreview('GEWISDB')).rejects.toMatchObject({
      status: 503,
      message: 'GEWISDB is not ready for syncing',
    });
  });
});

describe('useUserSyncPreview', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    configureApiClient({ baseUrl: 'http://api.test' });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('runs only on demand, keeps previous data on failure and resets', async () => {
    respond(200, PREVIEW);
    let hook!: UserSyncPreviewHook;
    function Probe() {
      hook = useUserSyncPreview();
      return null;
    }
    act(() => root.render(<Probe />));
    expect(calls).toHaveLength(0);
    expect(hook.pending).toBe(false);
    expect(hook.data).toBeNull();
    expect(hook.error).toBeNull();

    await act(async () => {
      await hook.run('ALL');
    });
    expect(calls).toHaveLength(1);
    expect(hook.data).toEqual(PREVIEW);
    expect(hook.error).toBeNull();
    expect(hook.pending).toBe(false);

    respond(503, { code: 'SYNC_SOURCE_UNAVAILABLE', message: 'GEWISDB is not ready for syncing' });
    await act(async () => {
      await hook.run('GEWISDB');
    });
    expect(hook.data).toEqual(PREVIEW);
    expect(hook.error).toBeInstanceOf(ApiError);
    expect(hook.error).toMatchObject({ status: 503, message: 'GEWISDB is not ready for syncing' });

    act(() => hook.reset());
    expect(hook.data).toBeNull();
    expect(hook.error).toBeNull();
    expect(hook.pending).toBe(false);
  });

  it('ignores a superseded run and never retries automatically', async () => {
    let resolveFirst!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    let call = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call += 1;
        if (call === 1) return first;
        return Response.json({
          users: {
            passed: [{ id: 9, firstName: 'Fresh', lastName: 'User', type: 'MEMBER' }],
            failed: [],
            skipped: [],
          },
        });
      }),
    );

    let hook!: UserSyncPreviewHook;
    function Probe() {
      hook = useUserSyncPreview();
      return null;
    }
    act(() => root.render(<Probe />));

    let firstRun!: Promise<unknown>;
    await act(async () => {
      firstRun = hook.run('ALL');
    });
    let secondRun!: Promise<unknown>;
    await act(async () => {
      secondRun = hook.run('LDAP');
    });
    await act(async () => {
      await secondRun;
    });
    expect(hook.data?.users.passed[0]?.firstName).toBe('Fresh');
    await act(async () => {
      resolveFirst(
        Response.json({
          users: {
            passed: [{ id: 1, firstName: 'Stale', lastName: 'User', type: 'MEMBER' }],
            failed: [],
            skipped: [],
          },
        }),
      );
      await firstRun;
    });
    expect(hook.data?.users.passed[0]?.firstName).toBe('Fresh');
    expect(hook.pending).toBe(false);

    respond(500, { message: 'Internal server error.' });
    const before = calls.length;
    await act(async () => {
      await hook.run('ALL');
    });
    expect(calls.length).toBe(before + 1);
    expect(hook.error).toMatchObject({ status: 500 });
  });
});
