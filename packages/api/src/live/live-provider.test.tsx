// @vitest-environment happy-dom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LiveProvider,
  useLiveReconnect,
  useLiveRoom,
  type LiveHandlers,
  type LiveRoom,
} from '../index';
import { fakeSockets } from './fake-socket';

describe('useLiveRoom', () => {
  let host: HTMLElement;
  let root: Root;
  let fakes: ReturnType<typeof fakeSockets>;
  let live: ReturnType<typeof useLiveRoom>;

  function Sales({ room, handlers }: { room: LiveRoom | null; handlers: LiveHandlers }) {
    live = useLiveRoom(room, handlers);
    return null;
  }

  function render(
    token: string | null,
    { room = 'pos:5:transactions' as LiveRoom | null, handlers = {} as LiveHandlers } = {},
    mounted = true,
  ) {
    act(() => {
      root.render(
        <StrictMode>
          <LiveProvider token={token} createSocket={fakes.createSocket}>
            {mounted && <Sales room={room} handlers={handlers} />}
          </LiveProvider>
        </StrictMode>,
      );
    });
  }

  function confirmJoin() {
    act(() => {
      fakes.latest().receive('connect');
      fakes.latest().answer();
    });
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fakes = fakeSockets();
    host = document.createElement('div');
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it('reports the room as live once the server confirms', () => {
    render('first');
    expect(live).toEqual({ status: 'joining', joins: 0 });

    confirmJoin();

    expect(live).toEqual({ status: 'live', joins: 1 });
  });

  it('connects again with a new token and keeps counting joins', () => {
    render('first');
    confirmJoin();
    const old = fakes.latest();

    render('second');

    expect(old.closed).toBe(true);
    expect(fakes.latest().token).toBe('second');
    expect(live.status).toBe('joining');
    confirmJoin();
    expect(live).toEqual({ status: 'live', joins: 2 });
  });

  it('ignores events of an old connection and calls the newest handlers', () => {
    const first = vi.fn();
    const second = vi.fn();
    const sale = { id: 1, pointOfSale: { id: 5 } };
    render('first', { handlers: { 'transaction:created': first } });
    confirmJoin();
    const old = fakes.latest();
    render('second', { handlers: { 'transaction:created': second } });
    confirmJoin();

    act(() => old.receive('transaction:created', sale));
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();

    act(() => fakes.latest().receive('transaction:created', sale));
    expect(second).toHaveBeenCalledExactlyOnceWith(sale);
    expect(first).not.toHaveBeenCalled();
  });

  it('leaves the room and closes the connection on unmount', () => {
    render('first');
    confirmJoin();
    const socket = fakes.latest();

    render('first', {}, false);

    expect(socket.rooms('unsubscribe')).toEqual(['pos:5:transactions']);
    expect(socket.closed).toBe(true);
  });

  it('does not connect without a token or a room', () => {
    render(null);
    expect(live.status).toBe('lost');
    render('first', { room: null });
    expect(live).toEqual({ status: 'joining', joins: 0 });
    expect(fakes.sockets.filter((socket) => !socket.closed)).toEqual([]);
  });

  it('subscribes to a terminal payment room and delivers updates', () => {
    const updated = vi.fn();
    const payment = { id: 42, state: 'paid' };
    render('first', {
      room: 'terminal_payment:42:updates',
      handlers: { 'terminal_payment:updated': updated },
    });
    expect(live).toEqual({ status: 'joining', joins: 0 });

    confirmJoin();
    expect(live).toEqual({ status: 'live', joins: 1 });
    expect(fakes.latest().rooms('subscribe')).toEqual(['terminal_payment:42:updates']);

    act(() => fakes.latest().receive('terminal_payment:updated', payment));
    expect(updated).toHaveBeenCalledExactlyOnceWith(payment);
  });

  it('reconnects through useLiveReconnect with a stable callback', () => {
    const callbacks: (() => void)[] = [];
    function Probe({ room }: { room: LiveRoom }) {
      live = useLiveRoom(room, {});
      callbacks.push(useLiveReconnect());
      return null;
    }

    const mount = (token: string | null) =>
      act(() => {
        root.render(
          <StrictMode>
            <LiveProvider token={token} createSocket={fakes.createSocket}>
              <Probe room="pos:5:transactions" />
            </LiveProvider>
          </StrictMode>,
        );
      });

    mount('first');
    confirmJoin();
    const firstSocket = fakes.latest();
    const firstCallback = callbacks[callbacks.length - 1]!;

    mount('first');
    const secondCallback = callbacks[callbacks.length - 1]!;
    expect(secondCallback).toBe(firstCallback);

    act(() => secondCallback());
    expect(firstSocket.closed).toBe(true);
    expect(fakes.latest()).not.toBe(firstSocket);
    expect(live.status).toBe('joining');

    confirmJoin();
    expect(live).toEqual({ status: 'live', joins: 2 });
  });

  it('returns a no-op from useLiveReconnect outside LiveProvider', () => {
    let reconnect: (() => void) | undefined;
    function Standalone() {
      reconnect = useLiveReconnect();
      return null;
    }

    act(() => {
      root.render(<Standalone />);
    });

    expect(reconnect).toBeTypeOf('function');
    expect(() => reconnect?.()).not.toThrow();
  });

  it('throws when useLiveRoom is called outside LiveProvider', () => {
    const standaloneRoot = createRoot(document.createElement('div'), {
      onUncaughtError: () => undefined,
    });
    function Standalone() {
      useLiveRoom('pos:5:transactions', {});
      return null;
    }

    expect(() => act(() => standaloneRoot.render(<Standalone />))).toThrow('LiveProvider');
    act(() => standaloneRoot.unmount());
  });
});
