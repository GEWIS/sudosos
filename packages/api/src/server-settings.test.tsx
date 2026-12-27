// @vitest-environment happy-dom
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from './client-setup';
import {
  invalidateMaintenanceQuery,
  invalidateWrappedEnabledQuery,
  openingCategoriesOptions,
  saveOpeningCategories,
  setMaintenanceModeEnabled,
  setWrappedEnabledValue,
  useServiceMessage,
  useSetMaintenanceMode,
  useSetOpeningCategories,
  useSetServiceMessage,
  useSetWrappedEnabled,
  useWrappedEnabled,
  wrappedEnabledOptions,
} from './domains/server-settings';
import type { ApiError } from './http';
import {
  getOpeningCategoriesQueryKey,
  getWrappedEnabledQueryKey,
  pingQueryKey,
} from './generated/@tanstack/react-query.gen';
import type {
  OpeningCategoriesResponse,
  ServiceMessageResponse,
  WrappedEnabledResponse,
} from './generated/types.gen';
import { createSudososQueryClient } from './query-client';
import { SudososApiProvider } from './session';

const calls: Array<{ url: string; method: string; body?: unknown }> = [];

function respond(status: number, body?: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      let parsedBody: unknown;
      if (request.method !== 'GET') {
        const contentType = request.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
          parsedBody = JSON.parse(await request.clone().text());
        }
      }
      calls.push({ url: request.url, method: request.method, body: parsedBody });
      return new Response(status === 204 ? null : JSON.stringify(body), {
        status,
        headers: status === 204 ? undefined : { 'Content-Type': 'application/json' },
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

describe('server settings API domain', () => {
  it('reads wrapped-enabled from the server settings endpoint', async () => {
    respond(200, { enabled: true });
    const client = createSudososQueryClient();
    const options = wrappedEnabledOptions();
    expect(options.queryKey).toEqual(getWrappedEnabledQueryKey());

    const data = await client.fetchQuery(options);
    expect(data).toEqual({ enabled: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
    expect(new URL(calls[0]!.url).pathname).toBe('/server-settings/wrapped-enabled');
  });

  it('sends strict boolean bodies for both writes', async () => {
    respond(204);
    await setMaintenanceModeEnabled(true);
    expect(calls[0]!.method).toBe('PUT');
    expect(new URL(calls[0]!.url).pathname).toBe('/server-settings/maintenance-mode');
    expect(calls[0]!.body).toEqual({ enabled: true });

    respond(204);
    await setWrappedEnabledValue(false);
    expect(calls[1]!.method).toBe('PUT');
    expect(new URL(calls[1]!.url).pathname).toBe('/server-settings/wrapped-enabled');
    expect(calls[1]!.body).toEqual({ enabled: false });
  });

  it('reads and writes the opening categories', async () => {
    const categories = { beforeAlcoholTimeId: 3, fromAlcoholTimeId: null };
    respond(200, categories);
    const data = await createSudososQueryClient().fetchQuery(openingCategoriesOptions());
    expect(data).toEqual(categories);
    expect(calls[0]!.method).toBe('GET');
    expect(new URL(calls[0]!.url).pathname).toBe('/server-settings/opening-categories');

    respond(204);
    await saveOpeningCategories(categories);
    expect(calls[1]!.method).toBe('PUT');
    expect(new URL(calls[1]!.url).pathname).toBe('/server-settings/opening-categories');
    expect(calls[1]!.body).toEqual(categories);
  });

  it('maps backend errors to ApiError with the real status', async () => {
    respond(503, { code: 'MAINTENANCE_MODE', message: 'Service is in maintenance mode.' });
    await expect(setWrappedEnabledValue(true)).rejects.toMatchObject({
      status: 503,
      message: 'Service is in maintenance mode.',
    });
  });

  it('invalidates only the affected query for each helper', async () => {
    const client = createSudososQueryClient();
    const maintenanceKey = pingQueryKey();
    const wrappedKey = getWrappedEnabledQueryKey();
    const unrelatedKey = ['unrelated'];
    for (const key of [maintenanceKey, wrappedKey, unrelatedKey]) client.setQueryData(key, {});

    await invalidateMaintenanceQuery(client);
    expect(client.getQueryState(maintenanceKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(wrappedKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(unrelatedKey)?.isInvalidated).toBe(false);

    await invalidateWrappedEnabledQuery(client);
    expect(client.getQueryState(wrappedKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(unrelatedKey)?.isInvalidated).toBe(false);
  });
});

describe('server settings React hooks', () => {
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

  it('reads the service message and rereads it after a saved and a failed change', async () => {
    let stored = 'Top-ups are down';
    let fail = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request | string, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        const body = request.method === 'GET' ? undefined : JSON.parse(await request.clone().text());
        calls.push({ url: request.url, method: request.method, body });
        if (request.method === 'GET') return Response.json({ message: stored });
        stored = body.message;
        return fail
          ? Response.json({ message: 'Internal server error.' }, { status: 500 })
          : new Response(null, { status: 204 });
      }),
    );
    let message!: UseQueryResult<ServiceMessageResponse, ApiError>;
    let setMessage!: UseMutationResult<void, ApiError, string>;

    function Probe() {
      message = useServiceMessage();
      setMessage = useSetServiceMessage();
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    await vi.waitFor(() => expect(message.data).toEqual({ message: 'Top-ups are down' }));

    await act(async () => {
      await setMessage.mutateAsync('');
    });
    await vi.waitFor(() => expect(message.data).toEqual({ message: '' }));

    fail = true;
    await expect(
      act(async () => {
        await setMessage.mutateAsync('Saved, but the answer got lost');
      }),
    ).rejects.toMatchObject({ status: 500 });
    await vi.waitFor(() => expect(message.data).toEqual({ message: 'Saved, but the answer got lost' }));

    expect(calls.map(({ method, url, body }) => [method, new URL(url).pathname, body])).toEqual([
      ['GET', '/public/service-message', undefined],
      ['PUT', '/server-settings/service-message', { message: '' }],
      ['GET', '/public/service-message', undefined],
      ['PUT', '/server-settings/service-message', { message: 'Saved, but the answer got lost' }],
      ['GET', '/public/service-message', undefined],
    ]);
  });

  it.each([204, 500])('reads the opening categories again after a save that answers %i', async (status) => {
    respond(status, { message: 'Internal server error.' });
    const client = createSudososQueryClient();
    const key = getOpeningCategoriesQueryKey();
    let save!: UseMutationResult<void, ApiError, OpeningCategoriesResponse>;
    function Probe() {
      save = useSetOpeningCategories();
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    client.setQueryData(key, { beforeAlcoholTimeId: null, fromAlcoholTimeId: null });
    await act(async () => {
      await save.mutateAsync({ beforeAlcoholTimeId: 3, fromAlcoholTimeId: 4 }).catch(() => undefined);
    });
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('reads wrapped-enabled and invalidates each query after success and failure', async () => {
    let status = 204;
    let serverWrapped = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request | string, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        const body =
          request.method === 'GET' ? undefined : JSON.parse(await request.clone().text());
        calls.push({ url: request.url, method: request.method, body });
        if (request.method === 'GET') return Response.json({ enabled: serverWrapped });
        if (status === 204) {
          if (
            request.url.endsWith('/server-settings/wrapped-enabled') &&
            typeof body === 'object' &&
            body !== null &&
            'enabled' in body &&
            typeof body.enabled === 'boolean'
          ) {
            serverWrapped = body.enabled;
          }
          return new Response(null, { status: 204 });
        }
        return Response.json({ message: 'Internal server error.' }, { status });
      }),
    );

    const client = createSudososQueryClient();
    let wrapped!: UseQueryResult<WrappedEnabledResponse, ApiError>;
    let setMaintenance!: UseMutationResult<void, ApiError, boolean>;
    let setWrapped!: UseMutationResult<void, ApiError, boolean>;

    function Probe() {
      wrapped = useWrappedEnabled();
      setMaintenance = useSetMaintenanceMode();
      setWrapped = useSetWrappedEnabled();
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    await vi.waitFor(() => expect(wrapped.data).toEqual({ enabled: true }));
    const maintenanceKey = pingQueryKey();
    const wrappedKey = getWrappedEnabledQueryKey();
    const reset = () => {
      client.setQueryData(maintenanceKey, {});
      client.setQueryData(wrappedKey, {});
    };

    reset();
    await act(async () => {
      await setMaintenance.mutateAsync(true);
    });
    expect(client.getQueryState(maintenanceKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(wrappedKey)?.isInvalidated).toBe(false);

    reset();
    await act(async () => {
      await setWrapped.mutateAsync(false);
    });
    await vi.waitFor(() => expect(wrapped.data).toEqual({ enabled: false }));

    status = 500;
    reset();
    await expect(
      act(async () => {
        await setMaintenance.mutateAsync(true);
      }),
    ).rejects.toMatchObject({ status: 500 });
    expect(client.getQueryState(maintenanceKey)?.isInvalidated).toBe(true);

    reset();
    const callsBeforeFailure = calls.length;
    await expect(
      act(async () => {
        await setWrapped.mutateAsync(true);
      }),
    ).rejects.toMatchObject({ status: 500 });
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(callsBeforeFailure + 1));

    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'GET /server-settings/wrapped-enabled',
      'PUT /server-settings/maintenance-mode',
      'PUT /server-settings/wrapped-enabled',
      'GET /server-settings/wrapped-enabled',
      'PUT /server-settings/maintenance-mode',
      'PUT /server-settings/wrapped-enabled',
      'GET /server-settings/wrapped-enabled',
    ]);
  });
});
