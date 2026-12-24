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
});
