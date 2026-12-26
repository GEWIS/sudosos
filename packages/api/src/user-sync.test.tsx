// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from './client-setup';
import { beginPreview, readPreview, useUserSyncPreview } from './domains/user-sync';
import { createSudososQueryClient } from './query-client';
import { SudososApiProvider } from './session';

const task = {
  id: 17,
  type: 'user-sync-preview',
  status: 'pending',
  attempts: 0,
  maxAttempts: 5,
  retryable: false,
};
const page = { task: 17, outcome: 'passed' as const, page: 2, pageSize: 20 };
const result = {
  task: { ...task, status: 'completed' },
  _pagination: { count: 21, skip: 20, take: 20 },
  records: [{ id: 31, outcome: 'passed' }],
};

const fetchMock = vi.fn<(request: Request) => Promise<Response>>();

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('user sync API', () => {
  it('starts once with POST and reads only the requested category and page', async () => {
    fetchMock.mockImplementation(async () => Response.json(task, { status: 202 }));
    for (const source of ['ALL', 'LDAP', 'GEWISDB'] as const) {
      expect(await beginPreview(source)).toEqual(task);
      const request = fetchMock.mock.calls.at(-1)![0];
      expect(request.method).toBe('POST');
      expect(new URL(request.url).searchParams.get('service')).toBe(
        source === 'ALL' ? null : source.toLowerCase(),
      );
    }
    fetchMock.mockResolvedValueOnce(Response.json(result));
    expect(await readPreview(page)).toEqual(result);
    const request = fetchMock.mock.calls.at(-1)![0];
    expect(request.method).toBe('GET');
    expect(new URL(request.url).pathname).toBe('/sync/users/17');
    expect(Object.fromEntries(new URL(request.url).searchParams)).toEqual({
      outcome: 'passed',
      skip: '20',
      take: '20',
    });
  });

  it('rejects invalid starts, unrelated results and source errors', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(result))
      .mockResolvedValueOnce(Response.json({ message: 'Unavailable' }, { status: 400 }));
    await expect(beginPreview('ALL')).rejects.toMatchObject({ status: 0 });
    await expect(readPreview({ ...page, task: 12 })).rejects.toMatchObject({ status: 0 });
    await expect(beginPreview('LDAP')).rejects.toMatchObject({ status: 400, message: 'Unavailable' });
  });

  it.each(['completed', 'failed'])('polls an existing preview until %s without posting', async (status) => {
    vi.useFakeTimers();
    const client = createSudososQueryClient();
    const root = createRoot(document.createElement('div'));
    fetchMock
      .mockResolvedValueOnce(Response.json({ ...result, records: [], task }))
      .mockResolvedValueOnce(Response.json({ ...result, task: { ...task, status } }));
    let preview!: ReturnType<typeof useUserSyncPreview>;
    function Probe() {
      preview = useUserSyncPreview(page, vi.fn());
      return null;
    }
    try {
      await act(async () =>
        root.render(
          <SudososApiProvider queryClient={client}>
            <Probe />
          </SudososApiProvider>,
        ),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(preview.pending).toBe(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2550);
      });
      expect(preview.pending).toBe(false);
      expect(preview.failed).toBe(status === 'failed');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(fetchMock.mock.calls.map(([r]) => r.method)).toEqual(['GET', 'GET']);
    } finally {
      act(() => root.unmount());
      client.clear();
    }
  });
});
