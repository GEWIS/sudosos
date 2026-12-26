import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSockets } from './fake-socket';
import { createLiveClient, type LiveHandlers } from './live-client';

const ROOM = 'pos:5:transactions';

function joined(handlers: LiveHandlers = {}) {
  const fakes = fakeSockets();
  const client = createLiveClient(fakes.createSocket);
  client.setToken('till');
  const leave = client.watch(ROOM, { onChange: () => {}, handlers: () => handlers });
  const socket = fakes.latest();
  socket.receive('connect');
  return { client, socket, leave, fakes, state: () => client.state(ROOM) };
}

describe('a live room', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is live only after the server confirms', () => {
    const { socket, state } = joined();
    expect(socket.rooms('subscribe')).toEqual([ROOM]);
    expect(state()).toEqual({ status: 'joining', joins: 0 });

    socket.answer();

    expect(state()).toEqual({ status: 'live', joins: 1 });
    vi.advanceTimersByTime(60_000);
    expect(socket.rooms('subscribe')).toHaveLength(1);
  });

  it('is lost after a refused join and tries again', () => {
    const { socket, state } = joined();

    socket.answer({ ok: false, code: 'FORBIDDEN' });
    expect(state().status).toBe('lost');

    vi.advanceTimersByTime(9_999);
    expect(socket.rooms('subscribe')).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(socket.rooms('subscribe')).toHaveLength(2);
    expect(state().status).toBe('lost');
    socket.answer();
    expect(state()).toEqual({ status: 'live', joins: 1 });
  });

  it('is lost when an answer does not come within 5 seconds', () => {
    const { socket, state } = joined();

    vi.advanceTimersByTime(4_999);
    expect(state().status).toBe('joining');
    vi.advanceTimersByTime(1);
    expect(state().status).toBe('lost');

    socket.answer();
    expect(state()).toEqual({ status: 'lost', joins: 0 });
    vi.advanceTimersByTime(10_000);
    expect(socket.rooms('subscribe')).toHaveLength(2);
  });

  it('joins again after every reconnect', () => {
    const { socket, state } = joined();
    socket.answer();

    socket.receive('disconnect');
    expect(state().status).toBe('lost');
    vi.advanceTimersByTime(60_000);
    expect(socket.rooms('subscribe')).toHaveLength(1);

    socket.receive('connect');
    socket.answer();
    expect(state()).toEqual({ status: 'live', joins: 2 });
  });

  it('is lost when the server cannot be reached', () => {
    const fakes = fakeSockets();
    const client = createLiveClient(fakes.createSocket);
    client.watch(ROOM, { onChange: () => {}, handlers: () => ({}) });
    client.setToken('till');

    fakes.latest().receive('connect_error');

    expect(client.state(ROOM).status).toBe('lost');
    expect(fakes.latest().sent).toEqual([]);
  });

  it('is lost when removed from the room and joins again', () => {
    const { socket, state } = joined();
    socket.answer();

    socket.receive('room:removed', { room: 'pos:6:transactions', code: 'FORBIDDEN' });
    expect(state().status).toBe('live');
    socket.receive('room:removed', { room: ROOM, code: 'UNAUTHENTICATED' });

    expect(state().status).toBe('lost');
    expect(socket.rooms('subscribe')).toHaveLength(2);
    socket.answer();
    expect(state()).toEqual({ status: 'live', joins: 2 });
  });

  it('hands each event to the room of its point of sale', () => {
    const created = vi.fn();
    const deleted = vi.fn();
    const { socket } = joined({ 'transaction:created': created, 'transaction:deleted': deleted });

    socket.receive('transaction:created', { id: 1, pointOfSale: { id: 5 } });
    socket.receive('transaction:created', { id: 2, pointOfSale: { id: 6 } });
    socket.receive('transaction:updated', { id: 3, pointOfSale: { id: 5 } });
    socket.receive('transaction:deleted', { id: 4, pointOfSale: { id: 5 } });

    expect(created.mock.calls).toEqual([[{ id: 1, pointOfSale: { id: 5 } }]]);
    expect(deleted.mock.calls).toEqual([[{ id: 4, pointOfSale: { id: 5 } }]]);
  });

  it('subscribes to a terminal payment room and routes updates by payment id', () => {
    const fakes = fakeSockets();
    const client = createLiveClient(fakes.createSocket);
    client.setToken('till');
    const updated42 = vi.fn();
    const updated99 = vi.fn();
    const posUpdated = vi.fn();
    const leave42 = client.watch('terminal_payment:42:updates', {
      onChange: () => {},
      handlers: () => ({ 'terminal_payment:updated': updated42 }),
    });
    const leave99 = client.watch('terminal_payment:99:updates', {
      onChange: () => {},
      handlers: () => ({ 'terminal_payment:updated': updated99 }),
    });
    const leavePos = client.watch(ROOM, {
      onChange: () => {},
      handlers: () => ({ 'terminal_payment:updated': posUpdated }),
    });
    const socket = fakes.latest();
    socket.receive('connect');
    expect(socket.rooms('subscribe')).toEqual([
      'terminal_payment:42:updates',
      'terminal_payment:99:updates',
      ROOM,
    ]);

    socket.answer({ ok: true }, 'terminal_payment:42:updates');
    expect(client.state('terminal_payment:42:updates')).toEqual({ status: 'live', joins: 1 });
    expect(client.state('terminal_payment:99:updates')).toEqual({ status: 'joining', joins: 0 });

    const payment = { id: 42, state: 'processing' };
    socket.receive('terminal_payment:updated', payment);
    socket.receive('terminal_payment:updated', { id: 100, state: 'paid' });

    expect(updated42.mock.calls).toEqual([[payment]]);
    expect(updated99).not.toHaveBeenCalled();
    expect(posUpdated).not.toHaveBeenCalled();

    leave42();
    leave99();
    leavePos();
    expect(socket.rooms('unsubscribe')).toEqual([
      'terminal_payment:42:updates',
      'terminal_payment:99:updates',
      ROOM,
    ]);
    expect(socket.closed).toBe(true);
  });

  it('is left only when its last watcher leaves', () => {
    const { client, socket, leave } = joined();
    const second = client.watch(ROOM, { onChange: () => {}, handlers: () => ({}) });
    expect(socket.rooms('subscribe')).toHaveLength(1);

    leave();
    expect(socket.rooms('unsubscribe')).toEqual([]);
    expect(socket.closed).toBe(false);

    second();
    expect(socket.rooms('unsubscribe')).toEqual([ROOM]);
    expect(socket.closed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(socket.rooms('subscribe')).toHaveLength(1);
  });

  it('tears down and re-subscribes watched rooms on reconnect', () => {
    const { client, socket: first, fakes, state } = joined();
    const leavePayment = client.watch('terminal_payment:42:updates', {
      onChange: () => {},
      handlers: () => ({}),
    });
    first.answer({ ok: true }, ROOM);
    first.answer({ ok: true }, 'terminal_payment:42:updates');
    expect(state()).toEqual({ status: 'live', joins: 1 });
    expect(client.state('terminal_payment:42:updates')).toEqual({ status: 'live', joins: 1 });

    client.reconnect();

    expect(first.closed).toBe(true);
    expect(fakes.sockets).toHaveLength(2);
    const reopened = fakes.latest();
    expect(reopened.token).toBe('till');
    expect(state()).toEqual({ status: 'joining', joins: 1 });
    expect(client.state('terminal_payment:42:updates')).toEqual({ status: 'joining', joins: 1 });

    reopened.receive('connect');
    expect(reopened.rooms('subscribe')).toEqual([ROOM, 'terminal_payment:42:updates']);
    reopened.answer({ ok: true }, ROOM);
    reopened.answer({ ok: true }, 'terminal_payment:42:updates');
    expect(state()).toEqual({ status: 'live', joins: 2 });
    expect(client.state('terminal_payment:42:updates')).toEqual({ status: 'live', joins: 2 });
    leavePayment();
  });

  it('does nothing on reconnect without a token', () => {
    const fakes = fakeSockets();
    const client = createLiveClient(fakes.createSocket);
    client.watch(ROOM, { onChange: () => {}, handlers: () => ({}) });

    client.reconnect();
    expect(fakes.sockets).toHaveLength(0);

    client.setToken(null);
    client.reconnect();
    expect(fakes.sockets).toHaveLength(0);
    expect(client.state(ROOM).status).toBe('lost');
  });
});

it('routes task updates only to the tasks room and unsubscribes on exit', () => {
  const receive = vi.fn();
  const other = vi.fn();
  const { client, socket, leave } = joined({ 'task:updated': other });
  const stop = client.watch('tasks:all', { onChange: () => {}, handlers: () => ({ 'task:updated': receive }) });
  socket.receive('task:updated', { id: 17 });
  expect(receive).toHaveBeenCalledWith({ id: 17 });
  expect(other).not.toHaveBeenCalled();
  stop();
  expect(socket.rooms('unsubscribe')).toContain('tasks:all');
  leave();
});
