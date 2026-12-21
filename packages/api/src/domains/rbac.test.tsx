// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  ROLE_PEOPLE_PAGE_SIZE,
  rolePeopleOptions,
  useRole,
  useRolePeople,
  useRoles,
} from './rbac';

describe('rbac domain queries', () => {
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reads the role users endpoint and pages it', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        calls.push(input.url);
        return Response.json({ _pagination: { take: ROLE_PEOPLE_PAGE_SIZE, skip: 20, count: 0 }, records: [] });
      }),
    );
    const client = createSudososQueryClient();
    const options = rolePeopleOptions(3, 2);
    await new QueryObserver(client, options as never).fetchOptimistic(options as never);

    const url = new URL(calls[0]!);
    expect(url.pathname).toBe('/rbac/roles/3/users');
    expect(url.searchParams.get('take')).toBe(String(ROLE_PEOPLE_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('20');
  });

  it('sends no request when the hooks are disabled', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    function Probe() {
      useRoles({ enabled: false });
      useRole(3, { enabled: false });
      useRolePeople(3, 1, { enabled: false });
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
