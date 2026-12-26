// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useTasks } from './domains/tasks';
import { fakeSockets } from './live/fake-socket';
import { LiveProvider } from './live/live-provider';
import { createSudososQueryClient } from './query-client';
import { SudososApiProvider } from './session';

it('refreshes the filtered queue and global counts after a burst, reconnect or conflicting retry', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const client = createSudososQueryClient();
  const sockets = fakeSockets();
  const root = createRoot(document.createElement('div'));
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);
    calls.push(request.method + ' ' + url.pathname);
    if (request.method === 'POST') return Response.json({ code: 'TASK_NOT_RETRYABLE' }, { status: 409 });
    if (url.pathname === '/api/v1/tasks/stats') return Response.json({ failed: 21 });
    expect(Object.fromEntries(url.searchParams)).toEqual({
      type: 'send-notification',
      status: 'failed',
      take: '20',
      skip: '20',
    });
    return Response.json({ records: [], _pagination: { count: 21, skip: 20, take: 20 } });
  });

  let queue!: ReturnType<typeof useTasks>;
  function Probe() {
    queue = useTasks({ status: 'failed', type: 'send-notification', page: 2, pageSize: 20 });
    return null;
  }
  const reads = ['GET /api/v1/tasks', 'GET /api/v1/tasks/stats'];
  try {
    await act(async () =>
      root.render(
        <SudososApiProvider queryClient={client}>
          <LiveProvider token="test" createSocket={sockets.createSocket}>
            <Probe />
          </LiveProvider>
        </SudososApiProvider>,
      ),
    );
    const socket = sockets.latest();
    const join = () => {
      socket.receive('connect');
      socket.answer();
    };
    await act(async () => {
      join();
    });
    expect(queue.live).toBe(true);
    calls.length = 0;
    await act(async () => {
      socket.receive('task:updated', { id: 17 });
      socket.receive('task:updated', { id: 18 });
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(calls.splice(0)).toEqual(reads);
    expect(queue.list.isSuccess).toBe(true);
    await act(async () => {
      socket.receive('disconnect');
    });
    expect(queue.live).toBe(false);
    await act(async () => {
      join();
    });
    expect(calls.splice(0)).toEqual(reads);
    await act(async () => {
      await expect(queue.retry.mutateAsync(17)).rejects.toMatchObject({ status: 409 });
    });
    expect(calls).toEqual(['POST /api/v1/tasks/17/retry', ...reads]);
  } finally {
    act(() => root.unmount());
    client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
