// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  AUDIT_LOG_PAGE_SIZE,
  auditLogEntriesOptions,
  auditLogOptions,
  useAuditLog,
  useAuditLogEntries,
} from './audit-log';

let urls: URL[] = [];
let respond: (url: URL) => Response | Promise<Response>;

function page(ids: number[]) {
  return Response.json({
    _pagination: { take: AUDIT_LOG_PAGE_SIZE, skip: 0, count: ids.length },
    records: ids.map((id) => ({ id })),
  });
}

beforeEach(() => {
  urls = [];
  respond = () => page([]);
  configureApiClient({ baseUrl: 'http://api.test' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      urls.push(url);
      return respond(url);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function sent(option: unknown): Promise<URLSearchParams> {
  await new QueryObserver(createSudososQueryClient(), option as never).fetchOptimistic(option as never);
  return urls.at(-1)!.searchParams;
}

describe('audit log query options', () => {
  it('is always stale and never retries', () => {
    for (const option of [auditLogOptions({ page: 1 }), auditLogEntriesOptions('Transaction', 4)]) {
      expect(option.staleTime).toBe(0);
      expect(option.retry).toBe(false);
    }
  });

  it('repeats the kinds and actions and sends the other filters once', async () => {
    const params = await sent(
      auditLogOptions({
        page: 3,
        entityTypes: ['Product', 'Role'],
        actions: ['product.update', 'role.assign'],
        actorId: 7,
        automated: false,
        fromDate: '2025-02-28T23:00:00.000Z',
        tillDate: '2025-03-31T22:00:00.000Z',
      }),
    );
    expect(urls[0]!.pathname).toBe('/audit-logs');
    expect(params.getAll('entityType')).toEqual(['Product', 'Role']);
    expect(params.getAll('action')).toEqual(['product.update', 'role.assign']);
    expect(params.get('actorId')).toBe('7');
    expect(params.get('automated')).toBe('false');
    expect(params.get('fromDate')).toBe('2025-02-28T23:00:00.000Z');
    expect(params.get('tillDate')).toBe('2025-03-31T22:00:00.000Z');
    expect(params.get('take')).toBe('25');
    expect(params.get('skip')).toBe('50');
  });

  it('leaves unused filters out', async () => {
    const params = await sent(auditLogOptions({ page: 1, entityTypes: [], actions: [] }));
    expect([...params.keys()].sort()).toEqual(['skip', 'take']);
  });

  it.each([
    [['Product'] as const, '12'],
    [['Product', 'Role'] as const, null],
    [[] as const, null],
  ])('sends the number only with exactly one kind (%j)', async (entityTypes, entityId) => {
    const params = await sent(auditLogOptions({ page: 1, entityTypes, entityId: '12' }));
    expect(params.get('entityId')).toBe(entityId);
  });

  it('asks for the history of one object', async () => {
    const params = await sent(auditLogEntriesOptions('Transaction', 9));
    expect(params.getAll('entityType')).toEqual(['Transaction']);
    expect(params.get('entityId')).toBe('9');
    expect(params.get('take')).toBe('50');
  });
});

describe('audit log hooks', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function render(probe: () => void) {
    const client = createSudososQueryClient();
    function Probe({ run }: { run: () => void }) {
      run();
      return null;
    }
    const show = (run: () => void) =>
      act(() =>
        root.render(
          <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
            <Probe run={run} />
          </SudososApiProvider>,
        ),
      );
    show(probe);
    return show;
  }

  it('asks for nothing while disabled', () => {
    render(() => {
      useAuditLog({ page: 1 }, false);
      useAuditLogEntries('Transfer', 4, false);
    });
    expect(urls).toHaveLength(0);
  });

  it('keeps the shown entries while the next filter loads', async () => {
    let log!: ReturnType<typeof useAuditLog>;
    let finish!: (response: Response) => void;
    respond = (url) =>
      url.searchParams.get('skip') === '0'
        ? page([1])
        : new Promise<Response>((resolve) => (finish = resolve));
    const show = render(() => {
      log = useAuditLog({ page: 1 });
      useAuditLogEntries('Transfer', 4, false);
    });
    await vi.waitFor(() => expect(log.data?.records[0]?.id).toBe(1));
    show(() => {
      log = useAuditLog({ page: 2 });
      useAuditLogEntries('Transfer', 4, false);
    });
    expect(log.isPlaceholderData).toBe(true);
    expect(log.data?.records[0]?.id).toBe(1);
    await vi.waitFor(() => expect(finish).toBeDefined());
    await act(async () => finish(page([2])));
    await vi.waitFor(() => expect(log.data?.records[0]?.id).toBe(2));
    expect(log.isPlaceholderData).toBe(false);
  });
});
