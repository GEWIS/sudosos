import { io } from 'socket.io-client';
import type { TaskResponse, TerminalPaymentResponse, TransactionResponse } from '../generated/types.gen';

export type PosRoom = `pos:${number}:transactions`;
export type TerminalPaymentRoom = `terminal_payment:${number}:updates`;
export type LiveRoom = 'tasks:all' | PosRoom | TerminalPaymentRoom;

export interface LiveEvents {
  'task:updated': TaskResponse;
  'transaction:created': TransactionResponse;
  'transaction:updated': TransactionResponse;
  'transaction:deleted': {
    id: number;
    version: number;
    pointOfSale: { id: number };
    from: { id: number };
  };
  'terminal_payment:updated': TerminalPaymentResponse;
}

export type LiveHandlers = { [E in keyof LiveEvents]?: (event: LiveEvents[E]) => void };

export type LiveStatus = 'joining' | 'live' | 'lost';

export interface LiveRoomState {
  status: LiveStatus;
  joins: number;
}

export interface LiveWatcher {
  onChange: () => void;
  handlers: () => LiveHandlers;
}

export interface LiveSocket {
  readonly connected: boolean;
  on(event: string, listener: (payload: unknown) => void): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  disconnect(): unknown;
}

export type LiveSocketFactory = (token: string) => LiveSocket;

export const connectLiveSocket: LiveSocketFactory = (token) =>
  io({ path: '/ws/socket.io', auth: { token }, transports: ['websocket'] });

const ACK_TIMEOUT_MS = 5_000;
const RETRY_MS = 10_000;
const EVENTS = [
  'task:updated',
  'transaction:created',
  'transaction:updated',
  'transaction:deleted',
  'terminal_payment:updated',
] as const;
const NOT_JOINED: LiveRoomState = { status: 'joining', joins: 0 };

function roomFor<E extends keyof LiveEvents>(event: E, payload: LiveEvents[E]): LiveRoom {
  if (event === 'task:updated') return 'tasks:all';
  if (event === 'terminal_payment:updated') {
    return `terminal_payment:${(payload as TerminalPaymentResponse).id}:updates`;
  }
  const transaction = payload as LiveEvents['transaction:deleted'];
  return `pos:${transaction.pointOfSale.id}:transactions`;
}

interface Room {
  state: LiveRoomState;
  watchers: Set<LiveWatcher>;
  attempt: number;
  timer?: ReturnType<typeof setTimeout>;
}

export function createLiveClient(createSocket: LiveSocketFactory) {
  const rooms = new Map<LiveRoom, Room>();
  let token: string | null | undefined;
  let socket: LiveSocket | null = null;

  function setStatus(room: Room, status: LiveStatus) {
    if (room.state.status === status) return;
    room.state = { ...room.state, status };
    room.watchers.forEach((watcher) => watcher.onChange());
  }

  function cancel(room: Room) {
    room.attempt += 1;
    clearTimeout(room.timer);
  }

  function join(name: LiveRoom, room: Room) {
    cancel(room);
    if (!socket?.connected) return;
    const { attempt } = room;
    room.timer = setTimeout(() => retryLater(name, room), ACK_TIMEOUT_MS);
    socket.emit('subscribe', name, (result: { ok: boolean }) => {
      if (attempt !== room.attempt) return;
      if (!result.ok) return retryLater(name, room);
      cancel(room);
      room.state = { status: 'live', joins: room.state.joins + 1 };
      room.watchers.forEach((watcher) => watcher.onChange());
    });
  }

  function retryLater(name: LiveRoom, room: Room) {
    cancel(room);
    setStatus(room, 'lost');
    room.timer = setTimeout(() => join(name, room), RETRY_MS);
  }

  function loseAll() {
    rooms.forEach((room) => {
      cancel(room);
      setStatus(room, 'lost');
    });
  }

  function dispatch<E extends keyof LiveEvents>(event: E, payload: LiveEvents[E]) {
    rooms.get(roomFor(event, payload))?.watchers.forEach((watcher) => {
      const handler = watcher.handlers()[event] as ((value: LiveEvents[E]) => void) | undefined;
      handler?.(payload);
    });
  }

  function open(withToken: string) {
    const opened = createSocket(withToken);
    socket = opened;
    const listen = (event: string, listener: (payload: unknown) => void) => {
      opened.on(event, (payload) => {
        if (socket === opened) listener(payload);
      });
    };
    listen('connect', () => rooms.forEach((room, name) => join(name, room)));
    listen('disconnect', loseAll);
    listen('connect_error', loseAll);
    listen('room:removed', (payload) => {
      const { room: name } = payload as { room: LiveRoom };
      const room = rooms.get(name);
      if (!room) return;
      setStatus(room, 'lost');
      join(name, room);
    });
    EVENTS.forEach((event) => {
      listen(event, (payload) => dispatch(event, payload as LiveEvents[typeof event]));
    });
    rooms.forEach((room) => setStatus(room, 'joining'));
  }

  function close() {
    socket?.disconnect();
    socket = null;
    loseAll();
  }

  return {
    state(name: LiveRoom): LiveRoomState {
      return rooms.get(name)?.state ?? NOT_JOINED;
    },

    setToken(next: string | null) {
      if (next === token) return;
      token = next;
      close();
      if (token && rooms.size > 0) open(token);
    },

    reconnect() {
      if (!token) return;
      close();
      open(token);
    },

    watch(name: LiveRoom, watcher: LiveWatcher) {
      const existing = rooms.get(name);
      const room: Room = existing ?? {
        state: token === null ? { status: 'lost', joins: 0 } : NOT_JOINED,
        watchers: new Set(),
        attempt: 0,
      };
      rooms.set(name, room);
      room.watchers.add(watcher);
      if (!socket && token) open(token);
      else if (!existing) join(name, room);

      return () => {
        room.watchers.delete(watcher);
        if (room.watchers.size > 0) return;
        cancel(room);
        rooms.delete(name);
        if (socket?.connected) socket.emit('unsubscribe', name);
        if (rooms.size === 0) close();
      };
    },
  };
}

export type LiveClient = ReturnType<typeof createLiveClient>;
