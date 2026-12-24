import type { LiveSocket } from './live-client';

type Listener = (payload: unknown) => void;
type Ack = (result: unknown) => void;

export class FakeSocket implements LiveSocket {
  connected = false;
  closed = false;
  readonly sent: { event: string; room: unknown; ack?: Ack }[] = [];
  private readonly listeners = new Map<string, Listener>();

  constructor(readonly token: string) {}

  on(event: string, listener: Listener) {
    this.listeners.set(event, listener);
  }

  emit(event: string, room: unknown, ack?: Ack) {
    this.sent.push({ event, room, ack });
  }

  disconnect() {
    this.closed = true;
    this.connected = false;
  }

  receive(event: string, payload?: unknown) {
    if (event === 'connect') this.connected = true;
    if (event === 'disconnect') this.connected = false;
    this.listeners.get(event)?.(payload);
  }

  rooms(event: 'subscribe' | 'unsubscribe') {
    return this.sent.filter((message) => message.event === event).map((message) => message.room);
  }

  answer(result: object = { ok: true }, room?: unknown) {
    const join = this.sent.findLast(
      (message) => message.event === 'subscribe' && (room === undefined || message.room === room),
    );
    join?.ack?.({ room: join.room, ...result });
  }
}

export function fakeSockets() {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    createSocket: (token: string) => {
      const socket = new FakeSocket(token);
      sockets.push(socket);
      return socket;
    },
    latest: () => sockets[sockets.length - 1]!,
  };
}
