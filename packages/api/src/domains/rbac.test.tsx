// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  POINTS_OF_SALE_PAGE_SIZE,
  rbacErrorKind,
  roleCashierPointsOfSaleOptions,
  ROLE_PEOPLE_PAGE_SIZE,
  rolePeopleOptions,
  useRole,
  useRoleCashierPointsOfSale,
  useRolePeople,
  useRoles,
} from './rbac';

describe('rbacErrorKind', () => {
  it.each([
    [400, 'DUPLICATE_ROLE_NAME', 'duplicate-name'],
    [400, 'RESERVED_ROLE_NAME', 'duplicate-name'],
    [400, 'DUPLICATE_PERMISSIONS', 'duplicate-permission'],
    [403, 'ROLE_ESCALATION', 'escalation'],
    [409, 'ROLE_MANAGEMENT_LOCKOUT', 'management-lockout'],
    [404, 'ROLE_NOT_FOUND', 'changed-concurrently'],
    [404, 'PERMISSION_NOT_FOUND', 'changed-concurrently'],
    [404, 'USER_NOT_FOUND', 'user-not-found'],
    [400, 'VALIDATION_ERROR', 'failed'],
    [400, 'INVALID_ROLE_NAME', 'failed'],
    [400, 'INVALID_PERMISSION', 'failed'],
    [400, 'UNKNOWN_PERMISSION', 'failed'],
    [400, 'SYSTEM_DEFAULT_ROLE', 'failed'],
  ])('maps %i %s to %s', (status, code, kind) => {
    expect(rbacErrorKind(new ApiError(status, 'nope', { code, message: 'nope' }))).toBe(kind);
  });

  it('treats errors without a code as failed', () => {
    expect(rbacErrorKind(new ApiError(400, 'Bad request', { valid: false, errors: ['Name in use'] }))).toBe(
      'failed',
    );
    expect(rbacErrorKind(new ApiError(500, 'boom'))).toBe('failed');
    expect(rbacErrorKind(new Error('offline'))).toBe('failed');
  });
});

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

  it('pages every point of sale and keeps those using the role as a cashier role', async () => {
    const pointOfSale = (id: number, roleIds: number[]) => ({
      id,
      name: `POS ${id}`,
      cashierRoles: roleIds.map((roleId) => ({ id: roleId, name: `Role ${roleId}` })),
    });
    const pages = [
      [pointOfSale(1, [3]), pointOfSale(2, [4])],
      [pointOfSale(3, [4, 3])],
    ];
    const calls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const url = new URL(input.url);
        calls.push(url);
        const skip = Number(url.searchParams.get('skip'));
        const records = skip === 0 ? pages[0] : skip === 2 ? pages[1] : [];
        return Response.json({ _pagination: { take: POINTS_OF_SALE_PAGE_SIZE, skip, count: 3 }, records });
      }),
    );
    const client = createSudososQueryClient();
    const options = roleCashierPointsOfSaleOptions(3);
    const observer = new QueryObserver(client, options);
    const result = await observer.refetch();

    expect(calls.map((url) => [url.pathname, url.searchParams.get('take'), url.searchParams.get('skip')])).toEqual([
      ['/pointsofsale', String(POINTS_OF_SALE_PAGE_SIZE), '0'],
      ['/pointsofsale', String(POINTS_OF_SALE_PAGE_SIZE), '2'],
    ]);
    expect(result.data?.map((pos) => pos.id)).toEqual([1, 3]);
  });

  it('sends no request when the hooks are disabled', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    function Probe() {
      useRoles({ enabled: false });
      useRole(3, { enabled: false });
      useRolePeople(3, 1, { enabled: false });
      useRoleCashierPointsOfSale(3, { enabled: false });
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
