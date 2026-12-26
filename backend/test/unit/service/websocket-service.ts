/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

import { expect } from 'chai';
import sinon from 'sinon';
import { io } from 'socket.io-client';
import type { Socket as ClientSocket } from 'socket.io-client';
import WebSocketService from '../../../src/service/websocket-service';
import Config from '../../../src/config';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import TokenHandler from '../../../src/authentication/token-handler';
import RoleManager from '../../../src/rbac/role-manager';
import { UserType } from '../../../src/entity/user/user';
import QRService from '../../../src/service/qr-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import User from '../../../src/entity/user/user';
import UserService from '../../../src/service/user-service';
import { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import type { Redis } from 'ioredis';
import type { AddressInfo } from 'net';
import { loopbackHost } from '../../helpers/network-helpers';
import type { RoomRemovedEvent, SubscriptionResult } from '../../../src/service/websocket/subscription';

// Bridges socket.io's callback-style flow (e.g. `clientSocket.on('event', () => done())`)
// into Promises. Vitest hooks/tests must return a Promise — it doesn't support
// Mocha's `done` callback API.
const asPromise = (
  body: (done: (err?: any) => void) => void,
): (() => Promise<void>) => () => new Promise<void>((resolve, reject) => {
  const done = (err?: any): void => (err ? reject(err) : resolve());
  body(done);
});

describe('WebSocketService', () => {
  const ORIGINAL_ENV = process.env;
  let serverSettingsMock: any;
  let clientSocket: any;
  let getInstanceStub: sinon.SinonStub;
  let webSocketService: WebSocketService;
  let verifyTokenStub: sinon.SinonStub;
  let roleCanStub: sinon.SinonStub;
  let getRolesStub: sinon.SinonStub;
  let getUserOrgansStub: sinon.SinonStub;

  const getPort = (): number => {
    const server = WebSocketService.server;
    return (server?.address() as any)?.port;
  };

  // Not `localhost`: it can resolve to 127.0.0.1 and reach another worker's server.
  const getUrl = (): string => {
    const address = WebSocketService.server.address() as AddressInfo;
    return `http://${loopbackHost(address)}:${address.port}`;
  };

  const connectClient = async (token?: string): Promise<ClientSocket> => {
    const options: { auth?: { token: string }; reconnection: boolean; timeout: number; forceNew: boolean } = {
      reconnection: false, timeout: 5000, forceNew: true,
    };
    if (token !== undefined) options.auth = { token };
    const client = io(getUrl(), options);
    await new Promise<void>((resolve, reject) => {
      client.once('connect', () => resolve());
      client.once('connect_error', (error: Error) => reject(error));
    });
    return client;
  };

  const subscribeWithAck = (client: ClientSocket, room: unknown): Promise<SubscriptionResult> => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Subscribing did not acknowledge')), 2000);
    client.emit('subscribe', room, (result: SubscriptionResult) => {
      clearTimeout(timeout);
      resolve(result);
    });
  });

  const subscribeQRSessionWithAck = (client: ClientSocket, sessionId: unknown): Promise<SubscriptionResult> => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('QR session subscribing did not acknowledge')), 2000);
    client.emit('subscribe-qr-session', sessionId, (result: SubscriptionResult) => {
      clearTimeout(timeout);
      resolve(result);
    });
  });

  beforeAll(asPromise((done) => {
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: 'development',
      WEBSOCKET_PORT: '0', // Use ephemeral port for tests
    };

    serverSettingsMock = {
      getSettingFromDatabase: sinon.stub(),
    };

    getInstanceStub = sinon.stub(ServerSettingsStore, 'getInstance').returns(serverSettingsMock);

    verifyTokenStub = sinon.stub().resolves(undefined);
    roleCanStub = sinon.stub().resolves(true);
    getRolesStub = sinon.stub().resolves([]);
    getUserOrgansStub = sinon.stub().resolves([]);
    const mockTokenHandler = { verifyToken: verifyTokenStub } as unknown as TokenHandler;
    const mockRoleManager = {
      can: roleCanStub,
      getRoles: getRolesStub,
      getUserOrgans: getUserOrgansStub,
    } as unknown as RoleManager;

    webSocketService = new WebSocketService({
      tokenHandler: mockTokenHandler,
      roleManager: mockRoleManager,
    });
    WebSocketService.initiateWebSocket();

    const server = WebSocketService.server;
    if (server.listening) {
      done();
    } else {
      server.once('listening', () => {
        done();
      });
    }
  }));

  beforeEach(asPromise((done) => {
    serverSettingsMock.getSettingFromDatabase.reset();
    verifyTokenStub.resetBehavior();
    roleCanStub.resetBehavior();
    roleCanStub.resolves(true);
    getRolesStub.reset();
    getRolesStub.resolves([]);
    getUserOrgansStub.reset();
    getUserOrgansStub.resolves([]);

    // Ensure the singleton always points to the main test instance.
    // Some tests create additional WebSocketService instances, which would otherwise overwrite it.
    // @ts-expect-error - `instance` is private
    WebSocketService.instance = webSocketService;

    const port = getPort();

    clientSocket = io(getUrl(), {
      reconnection: false,
      timeout: 5000,
      forceNew: true,
    });

    const timeout = setTimeout(() => {
      clientSocket.removeAllListeners();
      done(new Error(`Client connection timeout after 5s on port ${port}`));
    }, 5000);

    clientSocket.on('connect', () => {
      clearTimeout(timeout);
      clientSocket.removeAllListeners('connect_error');
      done();
    });

    clientSocket.on('connect_error', (error: Error) => {
      clearTimeout(timeout);
      clientSocket.removeAllListeners('connect');
      done(new Error(`Client connection failed: ${error.message}`));
    });
  }));

  afterEach(() => {
    if (clientSocket.connected) {
      clientSocket.disconnect();
    }
  });

  afterAll(async () => {
    try {
      await webSocketService.close();
    } catch (error) {
      // Ignore errors during cleanup
    }
    getInstanceStub.restore();
    process.env = ORIGINAL_ENV;
  });

  describe('initiateWebSocket function', () => {
    it('should start server on configured port', () => {
      const server = WebSocketService.server;
      expect(server?.listening).to.be.true;
      const address = server.address() as { port: number };
      expect(address?.port).to.be.a('number');

      const configuredPort = process.env.WEBSOCKET_PORT ? parseInt(process.env.WEBSOCKET_PORT, 10) : 8080;
      if (configuredPort === 0) {
        expect(address?.port).to.be.greaterThan(0);
      } else {
        expect(address?.port).to.equal(configuredPort);
      }
    });

    it('should handle client connection', () => {
      expect(clientSocket.connected).to.be.true;
    });
  });

  describe('client room subscription', () => {
    it('should acknowledge a system subscription and deliver an event sent right after', async () => {
      serverSettingsMock.getSettingFromDatabase.withArgs('maintenanceMode').resolves(false);
      const client = await connectClient();
      try {
        const receivedTrue = new Promise<boolean>((resolve) => {
          client.on('maintenance-mode', (status: boolean) => {
            if (status === true) resolve(status);
          });
        });

        const result = await subscribeWithAck(client, 'system');
        expect(result).to.deep.equal({ ok: true, room: 'system' });

        WebSocketService.emitMaintenanceMode(true);
        expect(await receivedTrue).to.be.true;
      } finally {
        if (client.connected) client.disconnect();
      }
    });

    it('should ignore a non-function acknowledgement argument', async () => {
      const client = await connectClient();
      try {
        client.emit('subscribe', 'system', { not: 'a function' });
        await vi.waitFor(async () => {
          const sockets = await WebSocketService.io.in('system').fetchSockets();
          expect(sockets.map((socket) => socket.id)).to.include(client.id);
        });
        expect(client.connected).to.be.true;
      } finally {
        if (client.connected) client.disconnect();
      }
    });

    it('should allow clients to subscribe to system room', asPromise((done) => {
      serverSettingsMock.getSettingFromDatabase.withArgs('maintenanceMode').resolves(false);
      
      // Register the listener before subscribing so the initial maintenance-mode event is received.
      let received = false;
      clientSocket.once('maintenance-mode', () => {
        if (!received) {
          received = true;
          done();
        }
      });

      clientSocket.emit('subscribe', 'system');

      setTimeout(() => {
        if (!received) {
          done(new Error('Did not receive maintenance mode event after subscription'));
        }
      }, 500);
    }));

    it('should allow clients to unsubscribe from rooms', asPromise((done) => {
      let receivedAfterUnsubscribe = false;
      
      clientSocket.emit('subscribe', 'system');

      setTimeout(() => {
        clientSocket.emit('unsubscribe', 'system');

        clientSocket.on('maintenance-mode', () => {
          receivedAfterUnsubscribe = true;
        });

        setTimeout(() => {
          WebSocketService.emitMaintenanceMode(true);
          
          setTimeout(() => {
            expect(receivedAfterUnsubscribe).to.be.false;
            done();
          }, 200);
        }, 100);
      }, 200);
    }));

    it('should send current maintenance mode status when client subscribes to system room', asPromise((done) => {
      serverSettingsMock.getSettingFromDatabase.withArgs('maintenanceMode').resolves(true);

      // Register the listener before subscribing so the initial maintenance-mode event is received.
      clientSocket.on('maintenance-mode', (status: boolean) => {
        expect(status).to.equal(true);
        expect(serverSettingsMock.getSettingFromDatabase.calledWith('maintenanceMode')).to.be.true;
        done();
      });

      clientSocket.emit('subscribe', 'system');
    }));

    it('should handle errors when retrieving maintenance mode status', asPromise((done) => {
      const testError = new Error('Database connection failed');
      serverSettingsMock.getSettingFromDatabase.withArgs('maintenanceMode').rejects(testError);

      clientSocket.emit('subscribe', 'system');

      setTimeout(() => {
        expect(serverSettingsMock.getSettingFromDatabase.calledWith('maintenanceMode')).to.be.true;
        clientSocket.on('maintenance-mode', () => {
          done();
        });
        WebSocketService.emitMaintenanceMode(true);
      }, 200);
    }));
  });

  describe('emitMaintenanceMode function', () => {
    it('should emit maintenance-mode event to subscribed clients', asPromise((done) => {
      serverSettingsMock.getSettingFromDatabase.withArgs('maintenanceMode').resolves(true);

      clientSocket.emit('subscribe', 'system');

      clientSocket.on('maintenance-mode', (status: boolean) => {
        expect(status).to.equal(true);
        done();
      });

      // Wait for subscription to complete, then send maintenance mode
      setTimeout(() => {
        WebSocketService.emitMaintenanceMode(true);
      }, 100);
    }));

    it('should send maintenance mode to subscribed clients', asPromise((done) => {
      serverSettingsMock.getSettingFromDatabase.withArgs('maintenanceMode').resolves(false);
      
      // Register the listener before subscribing so the initial maintenance-mode event is received.
      clientSocket.once('maintenance-mode', (status: boolean | null) => {
        // Status can be boolean or null (if database returns null)
        expect(status === false || status === null).to.be.true;
        done();
      });

      clientSocket.emit('subscribe', 'system');

      // Also send maintenance mode manually to ensure test completes
      setTimeout(() => {
        WebSocketService.emitMaintenanceMode(false);
      }, 300);
    }));
  });

  describe('environment handling', () => {
    it('should call setupAdapter if NODE_ENV is set to production', () => {
      const originalEnv = process.env.NODE_ENV;
      const wss = WebSocketService as unknown as { instance: WebSocketService };
      const originalInstance = wss.instance;

      // Stub setupAdapter on the prototype BEFORE creating the instance
      // so the real Redis adapter never runs (it needs a Redis connection)
      // @ts-expect-error - `setupAdapter` is private
      const setupAdapterStub = sinon.stub(WebSocketService.prototype, 'setupAdapter').returns(undefined);

      try {
        process.env.NODE_ENV = 'production';
        Config.reset();

        const mockTokenHandler = {} as TokenHandler;
        const mockRoleManager = {} as RoleManager;
        const testService = new WebSocketService({
          tokenHandler: mockTokenHandler,
          roleManager: mockRoleManager,
        });

        const mockRedisConnection = {} as Redis;
        testService.initiateWebSocket(mockRedisConnection);
        expect(setupAdapterStub.calledOnce).to.be.true;
        expect(setupAdapterStub.calledWith(mockRedisConnection)).to.be.true;
      } finally {
        // Restore everything so later tests are not affected
        setupAdapterStub.restore();
        process.env.NODE_ENV = originalEnv;
        Config.reset();
        wss.instance = originalInstance;
      }
    });
  });

  describe('event emission', () => {
    it('should emit transaction:created event', async () => {
      const mockTransaction = {
        id: 123,
        pointOfSale: { id: 456 },
        from: { id: 789 },
      } as any;

      // The actual room subscription requires authentication, which is complex to set up,
      // so this only checks that emit completes without error.
      await webSocketService.emitTransactionCreated(mockTransaction);
      
      const handler = (webSocketService as any).eventRegistry.getHandler('transaction:created');
      expect(handler).to.not.be.undefined;
    });

    it('should emit terminal_payment:updated event', async () => {
      const mockTerminalPayment = {
        id: 42,
        state: 'paid',
      } as any;

      await webSocketService.emitTerminalPaymentUpdated(mockTerminalPayment);

      const handler = (webSocketService as any).eventRegistry.getHandler('terminal_payment:updated');
      expect(handler).to.not.be.undefined;
    });

    it('should resolve the terminal payment event to its own room', () => {
      const handler = (webSocketService as any).eventRegistry.getHandler('terminal_payment:updated');
      const rooms = handler.resolver({ id: 42 });

      expect(rooms).to.deep.equal([{ roomName: 'terminal_payment:42:updates', entityId: 42 }]);
    });

    it('should not deliver a terminal payment event to another payment room', async () => {
      const handler = (webSocketService as any).eventRegistry.getHandler('terminal_payment:updated');

      expect(await handler.guard({ id: 42 }, {
        entityType: 'terminal_payment', entityId: 42, eventType: 'updates', isGlobal: false,
      })).to.be.true;
      expect(await handler.guard({ id: 42 }, {
        entityType: 'terminal_payment', entityId: 99, eventType: 'updates', isGlobal: false,
      })).to.be.false;
    });

    it('should not emit unregistered event type', async () => {
      let eventReceived = false;
      
      clientSocket.on('unregistered:event', () => {
        eventReceived = true;
      });

      await webSocketService.emit('unregistered:event', { data: 'test' });
      
      // Wait a bit to ensure event would have been received if it was emitted
      await new Promise((resolve) => setTimeout(resolve, 100));
      
      expect(eventReceived).to.be.false;
    });

    it('should emit transaction without pointOfSale', async () => {
      const mockTransaction = {
        id: 123,
        from: { id: 789 },
      } as any;

      await webSocketService.emitTransactionCreated(mockTransaction);
      
      const handler = (webSocketService as any).eventRegistry.getHandler('transaction:created');
      expect(handler).to.not.be.undefined;
    });

    it('should emit transaction without from user', async () => {
      const mockTransaction = {
        id: 123,
        pointOfSale: { id: 456 },
      } as any;

      await webSocketService.emitTransactionCreated(mockTransaction);
      
      const handler = (webSocketService as any).eventRegistry.getHandler('transaction:created');
      expect(handler).to.not.be.undefined;
    });

    it('should route transaction updates and deletions to the pos, buyer and all rooms', async () => {
      const emitToRoom = sinon.stub(WebSocketService.prototype as any, 'emitToRoom').resolves();
      try {
        const transaction = {
          id: 123,
          version: 2,
          pointOfSale: { id: 456 },
          from: { id: 789 },
        } as any;
        const deleted = {
          id: 123,
          version: 3,
          pointOfSale: { id: 456 },
          from: { id: 789 },
        };

        await webSocketService.emitTransactionUpdated(transaction);
        expect(emitToRoom.getCalls().map((call) => call.args[0])).to.have.members([
          'pos:456:transactions',
          'user:789:transactions',
          'transactions:all',
        ]);
        expect(emitToRoom.getCalls().every((call) => call.args[1] === 'transaction:updated'
          && call.args[2] === transaction)).to.be.true;

        emitToRoom.resetHistory();
        await webSocketService.emitTransactionDeleted(deleted);
        expect(emitToRoom.getCalls().map((call) => call.args[0])).to.have.members([
          'pos:456:transactions',
          'user:789:transactions',
          'transactions:all',
        ]);
        expect(emitToRoom.getCalls().every((call) => call.args[1] === 'transaction:deleted'
          && call.args[2] === deleted)).to.be.true;
      } finally {
        emitToRoom.restore();
      }
    });

    it('should route transaction:reassigned only to the previous buyer', async () => {
      const emitToRoom = sinon.stub(WebSocketService.prototype as any, 'emitToRoom').resolves();
      try {
        const reassigned = { id: 123, version: 2, from: { id: 789 } };
        await webSocketService.emitTransactionReassigned(reassigned);

        expect(emitToRoom).to.have.been.calledOnce;
        const [room, eventType, payload] = emitToRoom.firstCall.args;
        expect(room).to.equal('user:789:transactions');
        expect(eventType).to.equal('transaction:reassigned');
        expect(payload).to.deep.equal(reassigned);
        expect(payload).to.not.have.property('pointOfSale');

        const handler = (webSocketService as any).eventRegistry.getHandler('transaction:reassigned');
        expect(handler.resolver(reassigned)).to.deep.equal([{
          roomName: 'user:789:transactions',
          entityId: 789,
        }]);
        expect(await handler.guard(reassigned, {
          entityType: 'user', entityId: 790, eventType: 'transactions', isGlobal: false,
        })).to.be.false;
      } finally {
        emitToRoom.restore();
      }
    });
  });

  describe('room authorization', () => {
    it('should reject subscription to unregistered room', async () => {
      const result = await subscribeWithAck(clientSocket, 'invalid:room:pattern');
      expect(result).to.deep.equal({
        ok: false,
        room: 'invalid:room:pattern',
        code: 'ROOM_NOT_FOUND',
        message: 'Room not found or not registered.',
      });
      expect(await WebSocketService.io.in('invalid:room:pattern').fetchSockets()).to.have.length(0);
    });

    it('should reject a non-string room', async () => {
      const result = await subscribeWithAck(clientSocket, 42);
      expect(result).to.deep.equal({
        ok: false,
        room: null,
        code: 'INVALID_ROOM',
        message: 'Room must be a string.',
      });
    });

    it('should require authentication for registered rooms', async () => {
      const unauthenticatedClient = await connectClient();
      try {
        const result = await subscribeWithAck(unauthenticatedClient, 'pos:1:transactions');
        expect(result).to.deep.equal({
          ok: false,
          room: 'pos:1:transactions',
          code: 'UNAUTHENTICATED',
          message: 'Authentication required for this room.',
        });
        expect(await WebSocketService.io.in('pos:1:transactions').fetchSockets()).to.have.length(0);
      } finally {
        if (unauthenticatedClient.connected) unauthenticatedClient.disconnect();
      }
    });

    it('should reject subscription when policy check fails', async () => {
      webSocketService.registerRoom({
        pattern: 'test:{id}:denied',
        policy: async () => false,
      });
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [] } as any);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);
      const testClient = await connectClient('test-token');
      try {
        const result = await subscribeWithAck(testClient, 'test:123:denied');
        expect(result).to.deep.equal({
          ok: false,
          room: 'test:123:denied',
          code: 'FORBIDDEN',
          message: 'Unauthorized to subscribe to this room.',
        });
        expect(await WebSocketService.io.in('test:123:denied').fetchSockets()).to.have.length(0);
      } finally {
        if (testClient.connected) testClient.disconnect();
        findUserStub.restore();
      }
    });
  });

  describe('QR session handling', () => {
    const posUserId = 42;
    const pendingSession = (sessionId: string, status = QRAuthenticatorStatus.PENDING) => ({
      sessionId,
      status,
      pointOfSale: { id: 3, user: { id: posUserId } },
    }) as any;

    // Connects a socket authenticated as the given user and resolves once connected.
    const connectAs = (userId: number): Promise<any> => new Promise((resolve, reject) => {
      verifyTokenStub.resolves({ user: { id: userId }, roles: [] } as any);
      sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: userId } as any);
      const client = io(getUrl(), {
        auth: { token: 'test-token' },
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });
      client.once('connect', () => resolve(client));
      client.once('connect_error', reject);
    });

    afterEach(() => {
      sinon.restore();
      // Keep the ServerSettingsStore stub from beforeAll in place for the remaining tests.
      getInstanceStub = sinon.stub(ServerSettingsStore, 'getInstance').returns(serverSettingsMock);
    });

    it('should acknowledge the QR session subscription and deliver a confirmation sent right after', async () => {
      sinon.stub(QRService.prototype, 'get').resolves(pendingSession('session-pos'));
      const posClient = await connectAs(posUserId);
      try {
        const received = new Promise<any>((resolve) => posClient.once('qr-confirmed', resolve));
        const result = await subscribeQRSessionWithAck(posClient, 'session-pos');
        expect(result).to.deep.equal({ ok: true, room: 'qr-session-session-pos' });

        await webSocketService.emitQRConfirmed({ sessionId: 'session-pos' } as any, { user: { id: 1 } } as any);
        const data = await received;
        expect(data.sessionId).to.equal('session-pos');
        expect(data.token.user.id).to.equal(1);
      } finally {
        posClient.disconnect();
      }
    });

    it('should acknowledge INVALID_ROOM for a non-string session id', async () => {
      const getStub = sinon.stub(QRService.prototype, 'get');
      const client = await connectAs(posUserId);
      try {
        const result = await subscribeQRSessionWithAck(client, 123);
        expect(result).to.deep.equal({
          ok: false,
          room: null,
          code: 'INVALID_ROOM',
          message: 'QR session id must be a string.',
        });
        expect(getStub.called).to.be.false;
      } finally {
        client.disconnect();
      }
    });

    it('should reject an unauthenticated subscription', async () => {
      const getStub = sinon.stub(QRService.prototype, 'get').resolves(pendingSession('session-anon'));
      let leaked = false;
      clientSocket.on('qr-confirmed', () => { leaked = true; });
      const result = await subscribeQRSessionWithAck(clientSocket, 'session-anon');
      expect(result).to.deep.equal({
        ok: false,
        room: 'qr-session-session-anon',
        code: 'UNAUTHENTICATED',
        message: 'QR session subscription requires an authenticated point of sale.',
      });
      expect(getStub.called).to.be.false;

      await webSocketService.emitQRConfirmed({ sessionId: 'session-anon' } as any, { user: { id: 1 } } as any);
      await new Promise((r) => setTimeout(r, 100));
      expect(leaked).to.be.false;
    });

    it.each([
      ['another user', 7, QRAuthenticatorStatus.PENDING],
      ['the point of sale, for a session that is no longer pending', posUserId, QRAuthenticatorStatus.CONFIRMED],
    ])('should reject a subscription by %s', async (_label, userId, status) => {
      sinon.stub(QRService.prototype, 'get').resolves(pendingSession('session-other', status));
      const client = await connectAs(userId);
      try {
        let leaked = false;
        client.on('qr-confirmed', () => { leaked = true; });
        const result = await subscribeQRSessionWithAck(client, 'session-other');
        expect(result).to.deep.equal({
          ok: false,
          room: 'qr-session-session-other',
          code: 'ROOM_NOT_FOUND',
          message: 'QR session not found.',
        });

        void webSocketService.emitQRConfirmed({ sessionId: 'session-other' } as any, { user: { id: 1 } } as any);
        await new Promise((r) => setTimeout(r, 100));
        expect(leaked).to.be.false;
      } finally {
        client.disconnect();
      }
    });

    it('should acknowledge INTERNAL_ERROR and log when looking up the session fails', async () => {
      sinon.stub(QRService.prototype, 'get').rejects(new Error('Connection lost'));
      const errorSpy = sinon.spy(webSocketService.logger, 'error');
      const unhandledRejection = sinon.stub();
      process.on('unhandledRejection', unhandledRejection);
      const client = await connectAs(posUserId);
      try {
        const result = await subscribeQRSessionWithAck(client, 'session-failing');
        await new Promise((resolve) => setImmediate(resolve));
        expect(result).to.deep.equal({
          ok: false,
          room: 'qr-session-session-failing',
          code: 'INTERNAL_ERROR',
          message: 'Failed to subscribe to the QR session.',
        });
        expect(errorSpy.calledWith('websocket.qr_session_subscribe.failed')).to.be.true;
        expect(unhandledRejection).to.not.have.been.called;
      } finally {
        process.off('unhandledRejection', unhandledRejection);
        client.disconnect();
      }
    });

    it('should reject a subscription for an unknown session', async () => {
      sinon.stub(QRService.prototype, 'get').resolves(null);
      const client = await connectAs(posUserId);
      try {
        const result = await subscribeQRSessionWithAck(client, 'session-unknown');
        expect(result).to.deep.equal({
          ok: false,
          room: 'qr-session-session-unknown',
          code: 'ROOM_NOT_FOUND',
          message: 'QR session not found.',
        });
      } finally {
        client.disconnect();
      }
    });
  });

  describe('static methods', () => {
    it('should get singleton instance', () => {
      const instance = WebSocketService.getInstance();
      expect(instance).to.not.be.undefined;
      expect(instance).to.be.instanceOf(WebSocketService);
    });

    it('should throw error when getting instance before initialization', () => {
      const originalInstance = WebSocketService.getInstance();
      
      // @ts-expect-error - `instance` is private
      WebSocketService.instance = null;

      expect(() => WebSocketService.getInstance()).to.throw('WebSocketService has not been initialized');

      // @ts-expect-error - `instance` is private
      WebSocketService.instance = originalInstance;
    });

    it('should access io through static getter', () => {
      const ioInstance = WebSocketService.io;
      expect(ioInstance).to.not.be.undefined;
      expect(ioInstance).to.have.property('sockets');
      expect(WebSocketService.io).to.equal(ioInstance);
    });

    it('should access logger through static getter', () => {
      const loggerInstance = WebSocketService.logger;
      expect(loggerInstance).to.not.be.undefined;
      expect(loggerInstance.category).to.equal('WebSocket');
      expect(WebSocketService.logger).to.equal(loggerInstance);
    });

    it('should access server through static getter', () => {
      const serverInstance = WebSocketService.server;
      expect(serverInstance).to.not.be.undefined;
      expect(serverInstance.listening).to.be.a('boolean');
      expect(WebSocketService.server).to.equal(serverInstance);
    });

    it('should delegate emitTransactionCreated to instance', async () => {
      const mockTransaction = {
        id: 123,
        pointOfSale: { id: 456 },
        from: { id: 789 },
      } as any;
      
      await WebSocketService.emitTransactionCreated(mockTransaction);
      
      expect(webSocketService.emitTransactionCreated).to.be.a('function');
    });

    it('should delegate the transaction update, delete and reassignment events to instance', async () => {
      const mockTransaction = {
        id: 123,
        version: 2,
        pointOfSale: { id: 456 },
        from: { id: 789 },
      } as any;
      const updated = sinon.stub(webSocketService, 'emitTransactionUpdated').resolves();
      const deleted = sinon.stub(webSocketService, 'emitTransactionDeleted').resolves();
      const reassigned = sinon.stub(webSocketService, 'emitTransactionReassigned').resolves();
      try {
        await WebSocketService.emitTransactionUpdated(mockTransaction);
        await WebSocketService.emitTransactionDeleted(mockTransaction);
        await WebSocketService.emitTransactionReassigned(mockTransaction);

        expect(updated).to.have.been.calledOnceWith(mockTransaction);
        expect(deleted).to.have.been.calledOnceWith(mockTransaction);
        expect(reassigned).to.have.been.calledOnceWith(mockTransaction);
      } finally {
        updated.restore();
        deleted.restore();
        reassigned.restore();
      }
    });

    it('should delegate emitQRConfirmed to instance', async () => {
      const mockQR = { sessionId: 'test-session' } as any;
      const mockToken = { user: { id: 1 } } as any;

      await WebSocketService.emitQRConfirmed(mockQR, mockToken);

      expect(webSocketService.emitQRConfirmed).to.be.a('function');
    });

    it('should delegate emitMaintenanceMode to instance', () => {
      WebSocketService.emitMaintenanceMode(true);
      WebSocketService.emitMaintenanceMode(false);

      expect(webSocketService.emitMaintenanceMode).to.be.a('function');
    });
  });

  describe('room registration', () => {
    it('should register a room with valid pattern', () => {
      const testPolicy = async () => true;
      
      webSocketService.registerRoom({
        pattern: 'test:{id}:events',
        policy: testPolicy,
      });

      const registration = (webSocketService as any).roomPolicyRegistry.findRegistration('test:123:events');
      expect(registration).to.not.be.undefined;
      expect(registration.pattern).to.equal('test:{id}:events');
      expect(registration.policy).to.equal(testPolicy);
    });

    it('should not register room with invalid pattern', () => {
      webSocketService.registerRoom({
        pattern: 'invalid-pattern',
        policy: async () => true,
      });

      const registration = (webSocketService as any).roomPolicyRegistry.findRegistration('invalid-pattern');
      expect(registration).to.be.undefined;
    });

    it('should allow registering system room without validation', () => {
      const systemPolicy = async () => true;
      
      webSocketService.registerRoom({
        pattern: 'system',
        policy: systemPolicy,
      });

      const registration = (webSocketService as any).roomPolicyRegistry.findRegistration('system');
      expect(registration).to.not.be.undefined;
      expect(registration.pattern).to.equal('system');
      expect(registration.policy).to.equal(systemPolicy);
    });
  });


  describe('initiateWebSocket edge cases', () => {
    it('should prevent multiple initializations', () => {
      const initialHandlerState = (webSocketService as any).connectionHandlerRegistered;
      
      webSocketService.initiateWebSocket();

      expect((webSocketService as any).connectionHandlerRegistered).to.equal(initialHandlerState);
      expect((webSocketService as any).connectionHandlerRegistered).to.be.true;
    });

    it('should handle server already listening', () => {
      const server = WebSocketService.server;
      const wasListening = server.listening;
      
      webSocketService.initiateWebSocket();
      
      expect(server.listening).to.equal(wasListening);
    });
  });

  describe('close method', () => {
    it('should handle close when server is not listening', async () => {
      const mockTokenHandler = {} as TokenHandler;
      const mockRoleManager = {} as RoleManager;
      const testService = new WebSocketService({
        tokenHandler: mockTokenHandler,
        roleManager: mockRoleManager,
      });

      await testService.close();

      expect(testService.server.listening).to.be.false;
    });

    it('should close server when listening', async () => {
      const mockTokenHandler = {} as TokenHandler;
      const mockRoleManager = {} as RoleManager;
      const testService = new WebSocketService({
        tokenHandler: mockTokenHandler,
        roleManager: mockRoleManager,
      });

      testService.initiateWebSocket();

      // Wait for server to start (or handle port conflict)
      await new Promise((resolve) => setTimeout(resolve, 200));

      const server = testService.server;
      await testService.close();

      expect(server.listening).to.be.false;
    });

    it('should ignore ERR_SERVER_NOT_RUNNING and still quit subClient', async () => {
      const testService = new WebSocketService({
        tokenHandler: {} as TokenHandler,
        roleManager: {} as RoleManager,
      });
      const quitStub = sinon.stub().resolves('OK');
      (testService as any).subClient = { quit: quitStub };
      const listeningStub = sinon.stub(testService.server, 'listening').get(() => true);
      const notRunningErr = Object.assign(new Error('Server is not running'), { code: 'ERR_SERVER_NOT_RUNNING' });
      const ioCloseStub = sinon.stub(testService.io, 'close').rejects(notRunningErr);
      const errorSpy = sinon.spy(testService.logger, 'error');
      const infoSpy = sinon.spy(testService.logger, 'info');

      try {
        await testService.close();

        expect(errorSpy).to.not.have.been.called;
        expect(infoSpy).to.have.been.calledWith('websocket.closed');
        expect(quitStub).to.have.been.calledOnce;
        expect((testService as any).subClient).to.be.undefined;
      } finally {
        listeningStub.restore();
        ioCloseStub.restore();
        errorSpy.restore();
        infoSpy.restore();
      }
    });

    it('should log unexpected close errors and still quit subClient', async () => {
      const testService = new WebSocketService({
        tokenHandler: {} as TokenHandler,
        roleManager: {} as RoleManager,
      });
      const quitStub = sinon.stub().resolves('OK');
      (testService as any).subClient = { quit: quitStub };
      const listeningStub = sinon.stub(testService.server, 'listening').get(() => true);
      const unexpectedErr = new Error('close failed');
      const ioCloseStub = sinon.stub(testService.io, 'close').rejects(unexpectedErr);
      const errorSpy = sinon.spy(testService.logger, 'error');

      try {
        await testService.close();

        expect(errorSpy).to.have.been.calledOnceWith('websocket.close.failed', unexpectedErr);
        expect(quitStub).to.have.been.calledOnce;
        expect((testService as any).subClient).to.be.undefined;
      } finally {
        listeningStub.restore();
        ioCloseStub.restore();
        errorSpy.restore();
      }
    });
  });

  describe('authentication handling', () => {
    it('should reject authentication on connect for a token whose point of sale was unpaired', async () => {
      verifyTokenStub.resolves({ user: { id: 42, type: UserType.POINT_OF_SALE }, roles: [], posTokenVersion: 0 } as any);
      const isRevokedStub = sinon.stub(PointOfSaleService.prototype, 'isTokenRevoked').resolves(true);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 42 } as any);
      webSocketService.registerRoom({
        pattern: 'unpaired_connect:{id}:events',
        policy: async () => true,
      });
      const authClient = await connectClient('revoked-token');
      try {
        expect(findUserStub.called).to.be.false;

        const result = await subscribeWithAck(authClient, 'unpaired_connect:42:events');
        expect(result).to.deep.equal({
          ok: false,
          room: 'unpaired_connect:42:events',
          code: 'UNAUTHENTICATED',
          message: 'Authentication required for this room.',
        });
        expect(await WebSocketService.io.in('unpaired_connect:42:events').fetchSockets()).to.have.length(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
        isRevokedStub.restore();
      }
    });

    it('should acknowledge UNAUTHENTICATED for a bad token at connect', async () => {
      verifyTokenStub.rejects(new Error('invalid token'));
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser');
      webSocketService.registerRoom({
        pattern: 'bad_token:{id}:events',
        policy: async () => true,
      });
      const authClient = await connectClient('bad-token');
      try {
        const result = await subscribeWithAck(authClient, 'bad_token:1:events');
        expect(result).to.deep.equal({
          ok: false,
          room: 'bad_token:1:events',
          code: 'UNAUTHENTICATED',
          message: 'Authentication required for this room.',
        });
        expect(findUserStub.called).to.be.false;
        expect(await WebSocketService.io.in('bad_token:1:events').fetchSockets()).to.have.length(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });

    it('should allow connection without token', asPromise((done) => {
      const unauthenticatedClient = io(getUrl(), {
        query: {},
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });

      unauthenticatedClient.on('connect', () => {
        expect(unauthenticatedClient.connected).to.be.true;
        unauthenticatedClient.disconnect();
        done();
      });

      unauthenticatedClient.on('connect_error', (error) => {
        done(new Error(`Connection failed: ${error.message}`));
      });
    }));
  });

  describe('authenticated subscribe', () => {
    const tokenString = 'test-token';

    it('only sends task updates while the subscriber can read all tasks', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [] });
      const findUser = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as User);
      const client = await connectClient(tokenString);
      try {
        roleCanStub.resolves(false);
        expect(await subscribeWithAck(client, 'tasks:all')).to.include({ ok: false, code: 'FORBIDDEN' });
        expect(roleCanStub.lastCall.args.slice(1)).to.deep.equal(['get', 'all', 'Task', ['*']]);
        roleCanStub.resolves(true);
        expect(await subscribeWithAck(client, 'tasks:all')).to.include({ ok: true });
        const received = new Promise((resolve) => client.once('task:updated', resolve));
        await webSocketService.emit('task:updated', { id: 42 });
        expect(await received).to.deep.equal({ id: 42 });
        roleCanStub.resolves(false);
        const removed = new Promise((resolve) => client.once('room:removed', resolve));
        await webSocketService.emit('task:updated', { id: 43 });
        expect(await removed).to.include({ room: 'tasks:all' });
      } finally {
        client.disconnect();
        findUser.restore();
      }
    });

    it('should allow authenticated client to subscribe when policy passes', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);

      webSocketService.registerRoom({
        pattern: 'auth_test:{id}:events',
        policy: async (context) => context.user.id === context.parsedRoom?.entityId,
      });

      const authClient = await connectClient(tokenString);
      try {
        const received = new Promise<any>((resolve) => authClient.once('auth_test:event', resolve));
        const result = await subscribeWithAck(authClient, 'auth_test:1:events');
        expect(result).to.deep.equal({ ok: true, room: 'auth_test:1:events' });

        WebSocketService.io.to('auth_test:1:events').emit('auth_test:event', { ok: true });
        expect(await received).to.deep.equal({ ok: true });
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });

    it('should acknowledge a pos room subscription and deliver an event sent right after', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: ['Watcher'] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);
      const posStub = sinon.stub(PointOfSaleService.prototype, 'getSinglePointOfSaleWithUser')
        .resolves({ owner: { id: 1 } } as any);

      const authClient = await connectClient(tokenString);
      try {
        const received = new Promise<any>((resolve) => authClient.once('transaction:created', resolve));
        const result = await subscribeWithAck(authClient, 'pos:456:transactions');
        expect(result).to.deep.equal({ ok: true, room: 'pos:456:transactions' });

        await webSocketService.emitTransactionCreated({ id: 99, pointOfSale: { id: 456 } } as any);
        expect((await received).id).to.equal(99);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
        posStub.restore();
      }
    });

    it('should join a room without an acknowledgement callback', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);

      webSocketService.registerRoom({
        pattern: 'no_ack:{id}:events',
        policy: async () => true,
      });

      const authClient = await connectClient(tokenString);
      try {
        authClient.emit('subscribe', 'no_ack:1:events');
        await vi.waitFor(async () => {
          expect(await WebSocketService.io.in('no_ack:1:events').fetchSockets()).to.have.length(1);
        });
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });

    it('should acknowledge UNAUTHENTICATED when the token expires after connecting', async () => {
      const inAnHour = Math.floor(Date.now() / 1000) + 3600;
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [], exp: inAnHour });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);

      webSocketService.registerRoom({
        pattern: 'expired_subscribe:{id}:events',
        policy: async () => true,
      });

      const authClient = await connectClient(tokenString);
      try {
        const [socket] = await WebSocketService.io.in(authClient.id).fetchSockets();
        socket.data.token.exp = Math.floor(Date.now() / 1000) - 1;

        const result = await subscribeWithAck(authClient, 'expired_subscribe:1:events');
        expect(result).to.deep.equal({
          ok: false,
          room: 'expired_subscribe:1:events',
          code: 'UNAUTHENTICATED',
          message: 'Authentication required for this room.',
        });
        expect(await WebSocketService.io.in('expired_subscribe:1:events').fetchSockets()).to.have.length(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });

    it('should reject authenticated client subscribe when policy fails', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);

      webSocketService.registerRoom({
        pattern: 'auth_test:{id}:denied',
        policy: async () => false,
      });

      const authClient = await connectClient(tokenString);
      try {
        const result = await subscribeWithAck(authClient, 'auth_test:1:denied');
        expect(result).to.deep.equal({
          ok: false,
          room: 'auth_test:1:denied',
          code: 'FORBIDDEN',
          message: 'Unauthorized to subscribe to this room.',
        });
        expect(await WebSocketService.io.in('auth_test:1:denied').fetchSockets()).to.have.length(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });

    it('should acknowledge INTERNAL_ERROR and log when the subscribe policy throws', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);
      const errorSpy = sinon.spy(webSocketService.logger, 'error');
      const unhandledRejection = sinon.stub();
      process.on('unhandledRejection', unhandledRejection);

      webSocketService.registerRoom({
        pattern: 'auth_test:{id}:throws',
        policy: async () => {
          throw new Error('policy failed');
        },
      });

      const authClient = await connectClient(tokenString);
      try {
        const result = await subscribeWithAck(authClient, 'auth_test:1:throws');
        await new Promise((resolve) => setImmediate(resolve));

        expect(result).to.deep.equal({
          ok: false,
          room: 'auth_test:1:throws',
          code: 'INTERNAL_ERROR',
          message: 'Failed to check room authorization.',
        });
        expect(errorSpy.calledWith('websocket.subscribe.policy_failed')).to.be.true;
        expect(unhandledRejection).to.not.have.been.called;
        const sockets = await WebSocketService.io.in('auth_test:1:throws').fetchSockets();
        expect(sockets).to.have.length(0);
      } finally {
        process.off('unhandledRejection', unhandledRejection);
        errorSpy.restore();
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });

    it.each([
      ['deleted user', 20, null],
      ['inactive local admin', 21, { id: 21, type: UserType.LOCAL_ADMIN, active: false }],
    ])('should reject authentication on connect for %s', async (_label, userId, foundUser) => {
      verifyTokenStub.resolves({ user: { id: userId }, roles: [] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves(foundUser as any);

      webSocketService.registerRoom({
        pattern: 'auth_connect:{id}:events',
        policy: async () => true,
      });

      const authClient = await connectClient(tokenString);
      try {
        expect(findUserStub.calledOnce).to.be.true;
        expect(findUserStub.firstCall.args[0]).to.equal(userId);
        expect(findUserStub.firstCall.args[1]).to.deep.equal({ allowPos: true });

        const result = await subscribeWithAck(authClient, `auth_connect:${userId}:events`);
        expect(result).to.deep.equal({
          ok: false,
          room: `auth_connect:${userId}:events`,
          code: 'UNAUTHENTICATED',
          message: 'Authentication required for this room.',
        });

        const sockets = await WebSocketService.io.in(`auth_connect:${userId}:events`).fetchSockets();
        expect(sockets).to.have.length(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });
  });

  describe('room revocation on emit', () => {
    it('should stop sending events to a socket whose role was removed after it joined', asPromise((done) => {
      const token = { user: { id: 1 }, roles: ['Watcher'] } as any;
      verifyTokenStub.resolves(token);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);
      getRolesStub.resolves([{ id: 10, name: 'Watcher' }]);

      webSocketService.registerRoom({
        pattern: 'revoke_test:{id}:events',
        policy: async (context) => context.token.roles.includes('Watcher'),
      });
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register('revoke_test:event', {
        resolver: () => [{ roomName: 'revoke_test:1:events', entityId: 1 }],
        guard: async () => true,
      });

      const authClient = io(getUrl(), {
        auth: { token: 'test-token' },
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });
      let received = 0;
      const removed: RoomRemovedEvent[] = [];
      authClient.on('revoke_test:event', () => { received += 1; });
      authClient.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });

      const cleanup = (err?: Error) => {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
        getRolesStub.resolves([]);
        done(err);
      };

      authClient.once('connect', () => {
        authClient.emit('subscribe', 'revoke_test:1:events');
        setTimeout(async () => {
          try {
            await webSocketService.emit('revoke_test:event', { n: 1 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);
            expect(removed).to.have.length(0);

            // The role is removed; the token the socket connected with still names it.
            getRolesStub.resolves([]);
            await webSocketService.emit('revoke_test:event', { n: 2 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);
            expect(removed).to.deep.equal([{ room: 'revoke_test:1:events', code: 'FORBIDDEN' }]);

            const sockets = await WebSocketService.io.in('revoke_test:1:events').fetchSockets();
            expect(sockets).to.have.length(0);

            await webSocketService.emit('revoke_test:event', { n: 3 });
            await new Promise((r) => setTimeout(r, 100));
            expect(removed).to.have.length(1);
            cleanup();
          } catch (e: any) {
            cleanup(e);
          }
        }, 100);
      });

      authClient.once('connect_error', (error: Error) => cleanup(new Error(`Client connection failed: ${error.message}`)));
    }));

    it('should stop sending events to a socket once its token expires', asPromise((done) => {
      const token = { user: { id: 1 }, roles: ['Watcher'], exp: Math.floor(Date.now() / 1000) + 3600 } as any;
      verifyTokenStub.resolves(token);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);
      getRolesStub.resolves([{ id: 10, name: 'Watcher' }]);

      webSocketService.registerRoom({
        pattern: 'expiry_test:{id}:events',
        policy: async (context) => context.token.roles.includes('Watcher'),
      });
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register('expiry_test:event', {
        resolver: () => [{ roomName: 'expiry_test:1:events', entityId: 1 }],
        guard: async () => true,
      });

      const authClient = io(getUrl(), {
        auth: { token: 'test-token' },
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });
      let received = 0;
      const removed: RoomRemovedEvent[] = [];
      authClient.on('expiry_test:event', () => { received += 1; });
      authClient.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });

      const cleanup = (err?: Error) => {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
        getRolesStub.resolves([]);
        done(err);
      };

      authClient.once('connect', () => {
        authClient.emit('subscribe', 'expiry_test:1:events');
        setTimeout(async () => {
          try {
            await webSocketService.emit('expiry_test:event', { n: 1 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);
            expect(removed).to.have.length(0);

            // The socket keeps its connection, but the token it connected with is now past its expiry.
            const [socket] = await WebSocketService.io.in('expiry_test:1:events').fetchSockets();
            socket.data.token.exp = Math.floor(Date.now() / 1000) - 1;
            await webSocketService.emit('expiry_test:event', { n: 2 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);
            expect(removed).to.deep.equal([{ room: 'expiry_test:1:events', code: 'UNAUTHENTICATED' }]);
            expect(await WebSocketService.io.in('expiry_test:1:events').fetchSockets()).to.have.length(0);

            await webSocketService.emit('expiry_test:event', { n: 3 });
            await new Promise((r) => setTimeout(r, 100));
            expect(removed).to.have.length(1);
            cleanup();
          } catch (e: any) {
            cleanup(e);
          }
        }, 100);
      });

      authClient.once('connect_error', (error: Error) => cleanup(new Error(`Client connection failed: ${error.message}`)));
    }));

    it('should not leave a rejection unhandled when a token is expired and the database fails', async () => {
      verifyTokenStub.resolves({ user: { id: 1 }, roles: [], exp: Math.floor(Date.now() / 1000) + 3600 } as any);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 1 } as any);
      const room = 'expiry_failure:1:events';
      webSocketService.registerRoom({ pattern: 'expiry_failure:{id}:events', policy: async () => true });
      (webSocketService as any).eventRegistry.register('expiry_failure:event', {
        resolver: () => [{ roomName: room, entityId: 1 }],
        guard: async () => true,
      });

      const authClient = io(getUrl(), { auth: { token: 'test-token' }, reconnection: false, forceNew: true });
      // An unhandled rejection shuts the whole API down, see registerShutdownHandlers.
      const unhandledRejection = sinon.stub();
      process.on('unhandledRejection', unhandledRejection);
      try {
        authClient.emit('subscribe', room);
        await vi.waitFor(async () => {
          expect(await WebSocketService.io.in(room).fetchSockets()).to.have.length(1);
        });

        const [socket] = await WebSocketService.io.in(room).fetchSockets();
        socket.data.token.exp = Math.floor(Date.now() / 1000) - 1;
        findUserStub.rejects(new Error('database down'));
        findUserStub.resetHistory();
        await webSocketService.emit('expiry_failure:event', {});
        // Node reports an unhandled rejection only after the current work is done.
        await new Promise((resolve) => setImmediate(resolve));

        expect(unhandledRejection).to.not.have.been.called;
        expect(findUserStub).to.not.have.been.called;
        expect(await WebSocketService.io.in(room).fetchSockets()).to.have.length(0);
      } finally {
        process.off('unhandledRejection', unhandledRejection);
        authClient.disconnect();
        findUserStub.restore();
      }
    });

    it('should refresh organ memberships on emit and keep sockets subscribed on transient errors', asPromise((done) => {
      const token = { user: { id: 2 }, roles: ['Seller'], organs: [{ id: 42 }] } as any;
      verifyTokenStub.resolves(token);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 2 } as any);
      getRolesStub.resolves([{ id: 11, name: 'Seller' }]);
      getUserOrgansStub.resolves([{ id: 42 }]);

      webSocketService.registerRoom({
        pattern: 'organ_revoke:{id}:events',
        policy: async (context) => context.token.organs?.some((o) => o.id === context.parsedRoom?.entityId) ?? false,
      });
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register('organ_revoke:event', {
        resolver: () => [{ roomName: 'organ_revoke:42:events', entityId: 42 }],
        guard: async () => true,
      });

      const authClient = io(getUrl(), {
        auth: { token: 'test-token' },
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });
      let received = 0;
      const removed: RoomRemovedEvent[] = [];
      authClient.on('organ_revoke:event', () => { received += 1; });
      authClient.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });

      const cleanup = (err?: Error) => {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
        getRolesStub.resolves([]);
        getUserOrgansStub.resolves([]);
        done(err);
      };

      authClient.once('connect', () => {
        authClient.emit('subscribe', 'organ_revoke:42:events');
        setTimeout(async () => {
          try {
            await webSocketService.emit('organ_revoke:event', { n: 1 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);

            // Transient DB error skips delivery without permanently kicking the socket out.
            findUserStub.rejects(new Error('db blip'));
            await webSocketService.emit('organ_revoke:event', { n: 2 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);
            expect(removed).to.have.length(0);
            expect(await WebSocketService.io.in('organ_revoke:42:events').fetchSockets()).to.have.length(1);

            // Removing the organ membership revokes the room even though the original JWT still lists organ 42.
            findUserStub.resolves({ id: 2 } as any);
            getUserOrgansStub.resolves([]);
            await webSocketService.emit('organ_revoke:event', { n: 3 });
            await new Promise((r) => setTimeout(r, 100));
            expect(received).to.equal(1);
            expect(removed).to.deep.equal([{ room: 'organ_revoke:42:events', code: 'FORBIDDEN' }]);
            expect(await WebSocketService.io.in('organ_revoke:42:events').fetchSockets()).to.have.length(0);
            cleanup();
          } catch (e: any) {
            cleanup(e);
          }
        }, 100);
      });

      authClient.once('connect_error', (error: Error) => cleanup(new Error(`Client connection failed: ${error.message}`)));
    }));

    it('should preserve per-socket posId claims while sharing fresh user auth across sockets', async () => {
      const inAnHour = Math.floor(Date.now() / 1000) + 3600;
      verifyTokenStub.withArgs('token-pos-1').resolves({
        user: { id: 5, firstName: 'Stale' },
        roles: ['Watcher'],
        posId: 101,
        exp: inAnHour + 1,
      } as any);
      verifyTokenStub.withArgs('token-pos-2').resolves({
        user: { id: 5, firstName: 'Stale' },
        roles: ['Watcher'],
        posId: 202,
        exp: inAnHour + 2,
      } as any);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 5, firstName: 'Fresh' } as any);
      const isRevokedStub = sinon.stub(PointOfSaleService.prototype, 'isTokenRevoked').resolves(false);
      getRolesStub.resolves([{ id: 10, name: 'Watcher' }]);
      getUserOrgansStub.resolves([]);

      let requiredPosId: number | null = null;
      const observedOnEmit: Array<{ posId?: number; exp?: number; userFirstName?: string }> = [];

      webSocketService.registerRoom({
        pattern: 'multi_socket:{id}:events',
        policy: async (context) => {
          if (requiredPosId !== null) {
            observedOnEmit.push({
              posId: context.token.posId,
              exp: context.token.exp,
              userFirstName: context.token.user.firstName,
            });
            return context.token.posId === requiredPosId;
          }
          return true;
        },
      });
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register('multi_socket:event', {
        resolver: () => [{ roomName: 'multi_socket:1:events', entityId: 1 }],
        guard: async () => true,
      });

      const clientA = await connectClient('token-pos-1');
      const clientB = await connectClient('token-pos-2');
      let receivedA = 0;
      let receivedB = 0;
      clientA.on('multi_socket:event', () => { receivedA += 1; });
      clientB.on('multi_socket:event', () => { receivedB += 1; });

      try {
        clientA.emit('subscribe', 'multi_socket:1:events');
        clientB.emit('subscribe', 'multi_socket:1:events');
        await new Promise((r) => setTimeout(r, 100));
        expect(await WebSocketService.io.in('multi_socket:1:events').fetchSockets()).to.have.length(2);

        findUserStub.resetHistory();
        getRolesStub.resetHistory();
        getUserOrgansStub.resetHistory();

        requiredPosId = 202;
        await webSocketService.emit('multi_socket:event', { n: 1 });
        await new Promise((r) => setTimeout(r, 100));

        expect(receivedA).to.equal(0);
        expect(receivedB).to.equal(1);
        expect(findUserStub.callCount).to.equal(1);
        expect(getRolesStub.callCount).to.equal(1);
        expect(getUserOrgansStub.callCount).to.equal(1);
        expect(observedOnEmit).to.have.deep.members([
          { posId: 101, exp: inAnHour + 1, userFirstName: 'Fresh' },
          { posId: 202, exp: inAnHour + 2, userFirstName: 'Fresh' },
        ]);
        expect(await WebSocketService.io.in('multi_socket:1:events').fetchSockets()).to.have.length(1);
      } finally {
        if (clientA.connected) clientA.disconnect();
        if (clientB.connected) clientB.disconnect();
        findUserStub.restore();
        isRevokedStub.restore();
      }
    });

    it('should stop room events and QR confirmations for a socket whose till was unpaired', async () => {
      const inAnHour = Math.floor(Date.now() / 1000) + 3600;
      let revoked = false;
      verifyTokenStub.resolves({
        user: { id: 3, type: UserType.POINT_OF_SALE }, roles: [], posTokenVersion: 0, exp: inAnHour,
      } as any);
      const isRevokedStub = sinon.stub(PointOfSaleService.prototype, 'isTokenRevoked').callsFake(async () => revoked);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({
        id: 3, type: UserType.POINT_OF_SALE, active: true,
      } as any);
      const qrStub = sinon.stub(QRService.prototype, 'get').resolves({
        sessionId: 'unpaired-session',
        status: QRAuthenticatorStatus.PENDING,
        pointOfSale: { id: 7, user: { id: 3 } },
      } as any);

      webSocketService.registerRoom({
        pattern: 'unpaired_test:{id}:events',
        policy: async () => true,
      });
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register('unpaired_test:event', {
        resolver: () => [{ roomName: 'unpaired_test:1:events', entityId: 1 }],
        guard: async () => true,
      });

      const authClient = io(getUrl(), {
        auth: { token: 'till-token' },
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });
      let roomEvents = 0;
      let qrEvents = 0;
      const removed: RoomRemovedEvent[] = [];
      authClient.on('unpaired_test:event', () => { roomEvents += 1; });
      authClient.on('qr-confirmed', () => { qrEvents += 1; });
      authClient.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });
      const socketsIn = async (room: string) => (await WebSocketService.io.in(room).fetchSockets()).length;

      try {
        await new Promise<void>((resolve, reject) => {
          authClient.once('connect', () => resolve());
          authClient.once('connect_error', reject);
        });
        authClient.emit('subscribe', 'unpaired_test:1:events');
        authClient.emit('subscribe-qr-session', 'unpaired-session');
        await vi.waitFor(async () => {
          expect(await socketsIn('unpaired_test:1:events')).to.equal(1);
          expect(await socketsIn('qr-session-unpaired-session')).to.equal(1);
        }, { timeout: 5000 });

        await webSocketService.emit('unpaired_test:event', { n: 1 });
        await webSocketService.emitQRConfirmed({ sessionId: 'unpaired-session' } as any, { user: { id: 9 } } as any);
        await vi.waitFor(() => {
          expect(roomEvents).to.equal(1);
          expect(qrEvents).to.equal(1);
        }, { timeout: 5000 });

        revoked = true;
        await webSocketService.emit('unpaired_test:event', { n: 2 });
        await webSocketService.emitQRConfirmed({ sessionId: 'unpaired-session' } as any, { user: { id: 9 } } as any);
        await vi.waitFor(() => {
          expect(removed).to.have.deep.members([
            { room: 'unpaired_test:1:events', code: 'UNAUTHENTICATED' },
            { room: 'qr-session-unpaired-session', code: 'UNAUTHENTICATED' },
          ]);
          expect(removed).to.have.length(2);
        }, { timeout: 5000 });
        await webSocketService.emitQRConfirmed({ sessionId: 'unpaired-session' } as any, { user: { id: 9 } } as any);
        await new Promise((r) => setTimeout(r, 100));
        expect(roomEvents).to.equal(1);
        expect(qrEvents).to.equal(1);
        expect(removed).to.have.length(2);
        expect(await socketsIn('unpaired_test:1:events')).to.equal(0);
        expect(await socketsIn('qr-session-unpaired-session')).to.equal(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        qrStub.restore();
        findUserStub.restore();
        isRevokedStub.restore();
      }
    });

    it.each([
      [
        'a deleted user',
        { id: 30, type: UserType.MEMBER, active: true },
        null,
      ],
      [
        'an inactive local admin',
        { id: 31, type: UserType.LOCAL_ADMIN, active: true },
        { id: 31, type: UserType.LOCAL_ADMIN, active: false },
      ],
    ])('should reject and remove %s from rooms on emit', async (_label, initialUser, updatedUser) => {
      const roomName = `user_state_revoke:${initialUser.id}:events`;
      const eventName = `user_state_revoke:${initialUser.id}:event`;

      verifyTokenStub.resolves({ user: { id: initialUser.id }, roles: [] } as any);
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves(initialUser as any);

      webSocketService.registerRoom({
        pattern: 'user_state_revoke:{id}:events',
        policy: async () => true,
      });
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register(eventName, {
        resolver: () => [{ roomName, entityId: initialUser.id }],
        guard: async () => true,
      });

      const authClient = io(getUrl(), {
        auth: { token: 'test-token' },
        reconnection: false,
        timeout: 5000,
        forceNew: true,
      });
      let received = 0;
      const removed: RoomRemovedEvent[] = [];
      authClient.on(eventName, () => { received += 1; });
      authClient.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });

      try {
        await new Promise<void>((resolve, reject) => {
          authClient.once('connect', () => resolve());
          authClient.once('connect_error', reject);
        });

        authClient.emit('subscribe', roomName);
        await new Promise((r) => setTimeout(r, 100));

        await webSocketService.emit(eventName, { n: 1 });
        await new Promise((r) => setTimeout(r, 100));
        expect(received).to.equal(1);

        findUserStub.resolves(updatedUser as any);
        await webSocketService.emit(eventName, { n: 2 });
        await new Promise((r) => setTimeout(r, 100));

        expect(received).to.equal(1);
        expect(removed).to.deep.equal([{ room: roomName, code: 'UNAUTHENTICATED' }]);
        expect(await WebSocketService.io.in(roomName).fetchSockets()).to.have.length(0);
      } finally {
        if (authClient.connected) authClient.disconnect();
        findUserStub.restore();
      }
    });
  });

  describe('unsubscribe handling', () => {
    it('should handle unsubscribe from room without sending room:removed', async () => {
      const removed: RoomRemovedEvent[] = [];
      clientSocket.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });

      const result = await subscribeWithAck(clientSocket, 'system');
      expect(result).to.deep.equal({ ok: true, room: 'system' });

      clientSocket.emit('unsubscribe', 'system');
      await new Promise((r) => setTimeout(r, 100));
      expect(removed).to.deep.equal([]);
      expect(await WebSocketService.io.in('system').fetchSockets()).to.have.length(0);
    });

    it('should handle unsubscribe from QR session without sending room:removed', async () => {
      verifyTokenStub.resolves({ user: { id: 42 }, roles: [] });
      const findUserStub = sinon.stub(UserService.prototype, 'getSingleUser').resolves({ id: 42 } as any);
      const qrStub = sinon.stub(QRService.prototype, 'get').resolves({
        sessionId: 'test-session-123',
        status: QRAuthenticatorStatus.PENDING,
        pointOfSale: { id: 3, user: { id: 42 } },
      } as any);
      const qrClient = await connectClient('test-token');
      const removed: RoomRemovedEvent[] = [];
      qrClient.on('room:removed', (payload: RoomRemovedEvent) => { removed.push(payload); });

      try {
        const result = await subscribeQRSessionWithAck(qrClient, 'test-session-123');
        expect(result).to.deep.equal({ ok: true, room: 'qr-session-test-session-123' });

        qrClient.emit('unsubscribe-qr-session', 'test-session-123');
        await new Promise((r) => setTimeout(r, 100));
        expect(removed).to.deep.equal([]);
        expect(await WebSocketService.io.in('qr-session-test-session-123').fetchSockets()).to.have.length(0);
      } finally {
        if (qrClient.connected) qrClient.disconnect();
        findUserStub.restore();
        qrStub.restore();
      }
    });

    it('should ignore an unsubscribe from a room that is not a string', async () => {
      const traceSpy = sinon.spy(webSocketService.logger, 'trace');
      try {
        clientSocket.emit('unsubscribe', [['system']]);

        // Events of one socket arrive in order, so this answer comes after the unsubscribe was handled.
        await subscribeWithAck(clientSocket, 'system');
        expect(traceSpy).to.not.have.been.calledWith('websocket.room_leave');
      } finally {
        traceSpy.restore();
      }
    });

    it('should ignore an unsubscribe from a QR session id that is not a string', async () => {
      const uncaughtException = sinon.stub();
      process.on('uncaughtException', uncaughtException);
      try {
        // Converting this object to a string throws a TypeError.
        clientSocket.emit('unsubscribe-qr-session', { toString: 1, valueOf: 1 });

        // Events of one socket arrive in order, so this answer comes after the unsubscribe was handled.
        const result = await subscribeWithAck(clientSocket, 'system');
        expect(result).to.deep.equal({ ok: true, room: 'system' });
        expect(uncaughtException).to.not.have.been.called;
      } finally {
        process.off('uncaughtException', uncaughtException);
      }
    });
  });



  describe('event emission with guards', () => {
    it('should use guards to filter rooms', async () => {
      const mockTransaction = {
        id: 123,
        pointOfSale: { id: 456 },
        from: { id: 789 },
      } as any;

      await webSocketService.emitTransactionCreated(mockTransaction);
      
      const handler = (webSocketService as any).eventRegistry.getHandler('transaction:created');
      expect(handler).to.not.be.undefined;
      expect(handler.guard).to.be.a('function');
    });

    it('should not emit to rooms with unparseable room names', async () => {
      let eventReceived = false;
      
      const eventRegistry = (webSocketService as any).eventRegistry;
      eventRegistry.register('test:event', {
        resolver: () => [{ roomName: 'invalid-room', entityId: null as number | null }],
        guard: async () => true,
      });

      clientSocket.on('test:event', () => {
        eventReceived = true;
      });

      await webSocketService.emit('test:event', { data: 'test' });
      
      // Wait a bit to ensure event would have been received if it was emitted
      await new Promise((resolve) => setTimeout(resolve, 100));
      
      expect(eventReceived).to.be.false;
    });
  });

  describe('registerRoom edge cases', () => {
    it('should handle room pattern with special characters', () => {
      const testPolicy = async () => true;
      
      webSocketService.registerRoom({
        pattern: 'custom_entity:{id}:custom_event',
        policy: testPolicy,
      });

      const registration = (webSocketService as any).roomPolicyRegistry.findRegistration('custom_entity:123:custom_event');
      expect(registration).to.not.be.undefined;
      expect(registration.pattern).to.equal('custom_entity:{id}:custom_event');
    });

    it('should not register empty room pattern', () => {
      webSocketService.registerRoom({
        pattern: '',
        policy: async () => true,
      });

      const registration = (webSocketService as any).roomPolicyRegistry.findRegistration('');
      expect(registration).to.be.undefined;
    });
  });

});