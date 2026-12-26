// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiKeyResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  apiKeyErrorKind,
  apiKeyScopesOptions,
  apiKeysKey,
  apiKeysOptions,
  createApiKeyOptions,
  hasSameScopes,
  revokeApiKeyOptions,
  rollApiKeyOptions,
  updateApiKeyOptions,
  useApiKeys,
  useApiKeyScopes,
  useCreateApiKey,
  useRevokeApiKey,
  useRollApiKey,
  useUpdateApiKey,
} from './api-keys';

const SECRET = 'sudosos_a1B2c3-the-whole-secret';
const AUDIT_KEY = [{ _id: 'getAllAuditLogEntries', query: { skip: 0 } }];
const READ_INVOICES = { entity: 'Invoice', action: 'get', attributes: ['*'] };
const READ_TRANSFERS = { entity: 'Transfer', action: 'get', attributes: ['*'] };

const REPORTING: ApiKeyResponse = {
  id: 91,
  name: 'Reporting',
  prefix: 'sudosos_a1B2c3',
  createdBy: { id: 7, firstName: 'Sam', lastName: 'Admin' },
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresOn: null,
  active: true,
  expired: false,
  lastUsedAt: null,
  revision: 1,
  scopes: [READ_INVOICES],
};

type Answer = () => Response | Promise<Response>;

let host: HTMLDivElement;
let root: Root;
let client: ReturnType<typeof createSudososQueryClient>;
let answers: Record<string, Answer>;
let calls: { request: string; body: unknown }[];

const failure = (code: string, status: number): Answer => () =>
  Response.json({ code, message: code }, { status });

function isStale(key: readonly unknown[]) {
  return client.getQueryState(key)?.isInvalidated;
}

function mountHooks<T>(useHooks: () => T): () => T {
  let value!: T;
  function Probe() {
    value = useHooks();
    return null;
  }
  act(() =>
    root.render(
      <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
        <Probe />
      </SudososApiProvider>,
    ),
  );
  return () => value;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createSudososQueryClient();
  calls = [];
  answers = {
    'GET /api-keys': () => Response.json([REPORTING]),
    'GET /api-keys/scopes': () => Response.json([{ ...READ_INVOICES, optionalAttributes: [] }]),
    'POST /api-keys': () => Response.json({ ...REPORTING, secret: SECRET }, { status: 201 }),
    'PATCH /api-keys/91': () => Response.json({ ...REPORTING, revision: 2 }),
    'POST /api-keys/91/roll': () => Response.json({ ...REPORTING, revision: 2, secret: SECRET }),
    'DELETE /api-keys/91': () => new Response(null, { status: 204 }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const key = `${request.method} ${new URL(request.url).pathname}`;
      const text = await request.clone().text();
      calls.push({ request: key, body: text ? JSON.parse(text) : undefined });
      return answers[key]?.() ?? new Response(null, { status: 404 });
    }),
  );
  mountHooks(() => null);
  client.setQueryData(apiKeysKey(), [REPORTING]);
  client.setQueryData(AUDIT_KEY, { records: [] });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('apiKeyErrorKind', () => {
  it.each([
    ['DUPLICATE_API_KEY_NAME', 409, 'duplicate-name'],
    ['SCOPE_ESCALATION', 403, 'escalation'],
    ['API_KEY_CHANGED', 409, 'changed'],
    ['API_KEY_EXPIRED', 409, 'expired'],
    ['API_KEY_NOT_FOUND', 404, 'not-found'],
    ['SCOPE_NOT_ALLOWED', 400, 'failed'],
  ] as const)('reads %s as %s', (code, status, kind) => {
    expect(apiKeyErrorKind(new ApiError(status, code, { code }))).toBe(kind);
  });

  it('treats answers without a code, and lost connections, as failed', () => {
    expect(apiKeyErrorKind(new ApiError(500, 'Boom', null))).toBe('failed');
    expect(apiKeyErrorKind(new TypeError('Failed to fetch'))).toBe('failed');
  });
});

describe('hasSameScopes', () => {
  it('ignores the order of scopes and fields', () => {
    const people = { entity: 'User', action: 'get', attributes: ['id', 'email'] };
    expect(
      hasSameScopes([READ_INVOICES, people], [{ ...people, attributes: ['email', 'id'] }, READ_INVOICES]),
    ).toBe(true);
    expect(hasSameScopes([people], [{ ...people, attributes: ['id'] }])).toBe(false);
    expect(hasSameScopes([READ_INVOICES], [READ_INVOICES, people])).toBe(false);
  });
});

describe('API key queries', () => {
  it('always ask the server again, because they answer who has access', () => {
    expect(apiKeysOptions().staleTime).toBe(0);
    expect(apiKeyScopesOptions().staleTime).toBe(0);
  });

  it('ask nothing until they are enabled', async () => {
    client.clear();
    mountHooks(() => [useApiKeys({ enabled: false }), useApiKeyScopes({ enabled: false })]);
    expect(calls).toEqual([]);

    const read = mountHooks(() => ({
      keys: useApiKeys({ enabled: true }),
      scopes: useApiKeyScopes({ enabled: true }),
    }));
    await vi.waitFor(() => expect(read().scopes.data).toHaveLength(1));
    await vi.waitFor(() => expect(read().keys.data).toEqual([REPORTING]));
  });
});

describe('API key mutations', () => {
  it('are never retried, and wait for the reload only after an error', async () => {
    const options = [
      createApiKeyOptions(client),
      updateApiKeyOptions(client),
      rollApiKeyOptions(client),
      revokeApiKeyOptions(client),
    ];
    for (const { retry, networkMode, onSettled } of options) {
      client.setQueryData(apiKeysKey(), [REPORTING]);
      client.setQueryData(AUDIT_KEY, { records: [] });
      expect(retry).toBe(false);
      expect(networkMode).toBe('always');
      expect(onSettled(undefined, null)).toBeUndefined();
      expect(isStale(apiKeysKey())).toBe(true);
      expect(isStale(AUDIT_KEY)).toBe(true);
      expect(onSettled(undefined, new Error('lost'))).toBeInstanceOf(Promise);
    }
  });

  it.each(['create', 'roll'] as const)('forgets the secret after %s once it is reset', async (kind) => {
    const hooks = mountHooks(() => ({ create: useCreateApiKey(), roll: useRollApiKey() }));
    await act(async () => {
      if (kind === 'create') {
        await hooks().create.mutateAsync({ name: 'Reporting', expiresOn: null, scopes: [READ_INVOICES] });
      } else {
        await hooks().roll.mutateAsync({ id: 91, revision: 1, expiresOn: null });
      }
    });
    await vi.waitFor(() => expect(hooks()[kind].data?.secret).toBe(SECRET));

    act(() => hooks()[kind].reset());
    await vi.waitFor(() => expect(client.getMutationCache().getAll()).toEqual([]));
    const cached = client.getQueryCache().getAll().map((query) => query.state.data);
    expect(JSON.stringify(cached)).not.toContain(SECRET);
  });

  it('sends what was chosen, without the fields the server does not know', async () => {
    const hooks = mountHooks(() => ({
      create: useCreateApiKey(),
      update: useUpdateApiKey(),
      roll: useRollApiKey(),
      revoke: useRevokeApiKey(),
    }));
    const offered = { ...READ_INVOICES, optionalAttributes: [] };
    await act(async () => {
      await hooks().create.mutateAsync({ name: 'Reporting', expiresOn: '2027-12-26', scopes: [offered] });
      await hooks().update.mutateAsync({ apiKey: REPORTING, changes: { name: 'Reports' } });
      await hooks().roll.mutateAsync({ id: 91, revision: 2, expiresOn: null });
      await hooks().revoke.mutateAsync({ id: 91 });
    });
    expect(calls.filter(({ request }) => !request.startsWith('GET'))).toEqual([
      {
        request: 'POST /api-keys',
        body: { name: 'Reporting', expiresOn: '2027-12-26', scopes: [READ_INVOICES] },
      },
      { request: 'PATCH /api-keys/91', body: { name: 'Reports', revision: 1 } },
      { request: 'POST /api-keys/91/roll', body: { revision: 2, expiresOn: null } },
      { request: 'DELETE /api-keys/91', body: undefined },
    ]);
  });
});

describe('an update whose answer got lost', () => {
  const change = { apiKey: REPORTING, changes: { scopes: [READ_TRANSFERS] } };
  const saved = { ...REPORTING, revision: 2, scopes: [READ_TRANSFERS] };
  const update = () =>
    updateApiKeyOptions(client).mutationFn(change);

  it('counts as saved when the server did finish it', async () => {
    answers['PATCH /api-keys/91'] = failure('INTERNAL', 500);
    answers['GET /api-keys'] = () => Response.json([saved]);
    await expect(update()).resolves.toEqual(saved);
  });

  it('counts as saved when a second try finds the key already changed that way', async () => {
    answers['PATCH /api-keys/91'] = failure('API_KEY_CHANGED', 409);
    answers['GET /api-keys'] = () => Response.json([saved]);
    await expect(update()).resolves.toEqual(saved);
  });

  it('stays an error when the key did not change, or someone else changed it', async () => {
    answers['PATCH /api-keys/91'] = failure('INTERNAL', 500);
    await expect(update()).rejects.toMatchObject({ status: 500 });

    answers['PATCH /api-keys/91'] = failure('API_KEY_CHANGED', 409);
    answers['GET /api-keys'] = () => Response.json([{ ...REPORTING, name: 'Other', revision: 2 }]);
    await expect(update()).rejects.toMatchObject({ status: 409 });
  });

  it('stays an error when the keys cannot be loaded or the server refused it', async () => {
    answers['PATCH /api-keys/91'] = failure('INTERNAL', 500);
    answers['GET /api-keys'] = failure('INTERNAL', 500);
    await expect(update()).rejects.toMatchObject({ status: 500 });

    calls = [];
    answers['PATCH /api-keys/91'] = failure('SCOPE_ESCALATION', 403);
    await expect(update()).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(1);
  });
});
