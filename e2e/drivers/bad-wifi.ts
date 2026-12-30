import type { Page, Route, WebSocketRoute } from '@playwright/test';

type Wifi = 'good' | 'off' | 'silent';
type Message = string | Buffer;

interface Connection {
  socket: WebSocketRoute;
  held: Array<() => void>;
}

export class BadWifi {
  private readonly page: Page;
  private readonly connections = new Set<Connection>();
  private wifi: Wifi = 'good';
  private restored: Array<() => void> = [];

  public constructor(page: Page) {
    this.page = page;
  }

  public async install(): Promise<void> {
    await this.page.route('**/api/**', (route) => this.handle(route));
    await this.page.routeWebSocket(/\/ws\/socket\.io/, (socket) => this.connect(socket));
  }

  public async turnOff(): Promise<void> {
    this.wifi = 'off';
    await this.page.context().setOffline(true);
    await Promise.all([...this.connections].map(({ socket }) => socket.close()));
    this.connections.clear();
  }

  public goSilent(): void {
    this.wifi = 'silent';
  }

  public async restore(): Promise<void> {
    this.wifi = 'good';
    await this.page.context().setOffline(false);
    this.connections.forEach((connection) => {
      connection.held.splice(0).forEach((send) => send());
    });
    this.restored.splice(0).forEach((resume) => resume());
  }

  private async handle(route: Route): Promise<void> {
    if (this.wifi === 'off') return route.abort('internetdisconnected');
    if (this.wifi === 'silent') {
      await new Promise<void>((resolve) => this.restored.push(resolve));
    }
    await route.fallback().catch(() => undefined);
  }

  private connect(socket: WebSocketRoute): void {
    if (this.wifi === 'off') {
      void socket.close();
      return;
    }
    if (this.wifi === 'silent') return;
    const server = socket.connectToServer();
    const connection: Connection = { socket, held: [] };
    this.connections.add(connection);
    const pass = (send: (message: Message) => void) => (message: Message) => {
      if (this.wifi === 'silent') connection.held.push(() => send(message));
      else send(message);
    };
    socket.onMessage(pass((message) => server.send(message)));
    server.onMessage(pass((message) => socket.send(message)));
  }
}
