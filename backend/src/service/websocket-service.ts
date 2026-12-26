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

import type { TaskResponse } from '../controller/response/task-response';
import { Logger } from 'log4js';
import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
import type { DefaultEventsMap, RemoteSocket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import ServerSettingsStore from '../server-settings/server-settings-store';
import QRAuthenticator, { QRAuthenticatorStatus } from '../entity/authenticator/qr-authenticator';
import QRService from './qr-service';
import AuthenticationResponse from '../controller/response/authentication-response';
import TokenHandler from '../authentication/token-handler';
import JsonWebToken from '../authentication/json-web-token';
import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import PointOfSaleService from './point-of-sale-service';
import {
  TransactionDeletedResponse,
  TransactionReassignedResponse,
  TransactionResponse,
} from '../controller/response/transaction-response';
import { TerminalPaymentResponse } from '../controller/response/terminal-payment-response';
import { parseRoom } from './websocket/room-parser';
import { RoomPolicyRegistry, RoomRegistration } from './websocket/room-policy';
import {
  EventGuard, InPosGuard, ForUserGuard, ForTerminalPaymentGuard,
} from './websocket/event-guards';
import { EventRegistry, ResolvedRoom } from './websocket/event-registry';
import { RoomRemovalCode, RoomRemovedEvent, SubscriptionResult } from './websocket/subscription';
import { getPointOfSaleRelation } from './websocket/pos-relation-helper';
import { getTerminalPaymentRelation } from './websocket/terminal-payment-relation-helper';
import RoleManager from '../rbac/role-manager';
import Config from '../config';
import { getConfiguredLogger } from '../helpers/logging';
import { ConfigurationError } from '../errors';

const SYSTEM_ROOM = 'system';

interface SocketData {
  user: User;
  token: JsonWebToken;
}

/** The claims of a token that can change after the socket connected. */
type FreshUserAuth = Pick<JsonWebToken, 'user' | 'roles' | 'organs'>;

/** The transaction fields that pick the rooms a transaction event goes to. */
interface TransactionRoomEvent {
  from?: { id?: number };
  pointOfSale?: { id?: number };
}

export interface WebSocketServiceOptions {
  tokenHandler: TokenHandler;
  roleManager: RoleManager;
}

/**
 * @module websocket
 */
export default class WebSocketService {

  private static instance: WebSocketService | null = null;

  public readonly server = createServer();

  public readonly io = new Server(this.server);

  public readonly logger = getConfiguredLogger('WebSocket');

  private readonly tokenHandler: TokenHandler;

  private readonly roleManager: RoleManager;

  private readonly roomPolicyRegistry: RoomPolicyRegistry = new RoomPolicyRegistry();

  private readonly eventRegistry: EventRegistry = new EventRegistry();

  private connectionHandlerRegistered: boolean = false;

  private subClient: Redis | undefined;

  constructor(options: WebSocketServiceOptions) {
    this.tokenHandler = options.tokenHandler;
    this.roleManager = options.roleManager;
    this.registerTransactionRooms();
    this.registerTerminalPaymentRooms();
    this.registerRoom({
      pattern: 'tasks:all',
      policy: async (context) => this.roleManager.can(context.token.roles, 'get', 'all', 'Task', ['*']),
    });
    this.eventRegistry.register<TaskResponse>('task:updated', {
      resolver: () => [{ roomName: 'tasks:all', entityId: null }],
      guard: async (_, room) => room.isGlobal && room.entityType === 'tasks',
    });
    WebSocketService.instance = this;
  }

  /**
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static getInstance(): WebSocketService {
    if (!this.instance) {
      throw new ConfigurationError('WebSocketService has not been initialized. Create an instance first using: new WebSocketService({ tokenHandler, roleManager })');
    }
    return this.instance;
  }

  /**
   * Static getter for backward compatibility with tests.
   * @returns The Socket.IO server instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static get io(): Server {
    return this.getInstance().io;
  }

  /**
   * Static getter for backward compatibility with tests.
   * @returns The logger instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static get logger(): Logger {
    return this.getInstance().logger;
  }

  /**
   * Static getter for backward compatibility with tests.
   * @returns The HTTP server instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static get server(): ReturnType<typeof createServer> {
    return this.getInstance().server;
  }

  /**
   * Static method for backward compatibility with tests.
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static initiateWebSocket(redisConnection?: Redis): void {
    this.getInstance().initiateWebSocket(redisConnection);
  }

  /**
   * Sets up the Redis adapter so a broadcast from this pod's Socket.IO server
   * also reaches sockets connected to other pods. The adapter needs a
   * dedicated subscriber connection because a Redis client in subscribe mode
   * cannot issue any other commands, so it is duplicated from the shared
   * Redis connection.
   * @param redisConnection - The shared Redis connection to duplicate for pub/sub.
   */
  private setupAdapter(redisConnection: Redis): void {
    const subClient = redisConnection.duplicate();
    // Without a listener, an 'error' event (e.g. a Redis disconnect) crashes the process.
    subClient.on('error', (err: Error) => {
      this.logger.error('websocket.redis_sub_client_error', err);
    });
    this.subClient = subClient;
    this.io.adapter(createAdapter(redisConnection, subClient));
    this.logger.info('websocket.redis_adapter_initialized');
  }

  private registerTransactionRooms(): void {
    this.registerRoom({
      pattern: 'pos:{id}:transactions',
      policy: async (context) => {
        const posId = context.parsedRoom?.entityId;
        if (!posId) return false;

        const relation = await getPointOfSaleRelation(context.user.id, context.token, posId);
        return this.roleManager.can(context.token.roles, 'get', relation, 'Transaction', ['*']);
      },
    });

    this.registerRoom({
      pattern: 'user:{id}:transactions',
      policy: async (context) => {
        const userId = context.parsedRoom?.entityId;
        if (!userId) return false;

        const relation = context.user.id === userId ? 'own' : 'all';
        return this.roleManager.can(context.token.roles, 'get', relation, 'Transaction', ['*']);
      },
    });

    this.registerRoom({
      pattern: 'transactions:all',
      policy: async (context) => this.roleManager.can(context.token.roles, 'get', 'all', 'Transaction', ['*']),
    });

    const transactionRooms = (transaction: TransactionRoomEvent): ResolvedRoom[] => {
      const rooms: ResolvedRoom[] = [];

      if (transaction.pointOfSale?.id) {
        rooms.push({
          roomName: `pos:${transaction.pointOfSale.id}:transactions`,
          entityId: transaction.pointOfSale.id,
        });
      }

      if (transaction.from?.id) {
        rooms.push({
          roomName: `user:${transaction.from.id}:transactions`,
          entityId: transaction.from.id,
        });
      }

      rooms.push({
        roomName: 'transactions:all',
        entityId: null,
      });

      return rooms;
    };

    const transactionGuard: EventGuard<TransactionRoomEvent> = async (transaction, roomContext) => {
      if (roomContext.isGlobal) return true;

      switch (roomContext.entityType) {
        case 'pos':
          return InPosGuard(transaction, roomContext);
        case 'user':
          return ForUserGuard(transaction, roomContext);
        default:
          return false;
      }
    };

    const registerTransactionEvent = <T extends TransactionRoomEvent>(eventType: string): void => {
      this.eventRegistry.register<T>(eventType, {
        resolver: transactionRooms,
        guard: transactionGuard,
      });
    };

    registerTransactionEvent<TransactionResponse>('transaction:created');
    registerTransactionEvent<TransactionResponse>('transaction:updated');
    registerTransactionEvent<TransactionDeletedResponse>('transaction:deleted');

    this.eventRegistry.register<TransactionReassignedResponse>('transaction:reassigned', {
      resolver: (transaction) => [{
        roomName: `user:${transaction.from.id}:transactions`,
        entityId: transaction.from.id,
      }],
      guard: async (transaction, roomContext) => ForUserGuard(transaction, roomContext),
    });
  }

  /**
   * These rooms are scoped to a single payment rather than to a point of sale,
   * because a cancelled terminal payment has no transaction reference and
   * therefore no point of sale to route updates by.
   */
  private registerTerminalPaymentRooms(): void {
    this.registerRoom({
      pattern: 'terminal_payment:{id}:updates',
      policy: async (context) => {
        const terminalPaymentId = context.parsedRoom?.entityId;
        if (!terminalPaymentId) return false;

        const relation = await getTerminalPaymentRelation(context.user.id, terminalPaymentId);
        return this.roleManager.can(context.token.roles, 'get', relation, 'TerminalPayment', ['*']);
      },
    });

    this.eventRegistry.register<TerminalPaymentResponse>('terminal_payment:updated', {
      resolver: (terminalPayment) => [{
        roomName: `terminal_payment:${terminalPayment.id}:updates`,
        entityId: terminalPayment.id,
      }],
      guard: async (terminalPayment, roomContext) => ForTerminalPaymentGuard(terminalPayment, roomContext),
    });
  }

  public registerRoom(registration: RoomRegistration): void {
    const parsedPattern = parseRoom(registration.pattern);
    // The reserved room 'system' does not match a parseable pattern.
    if (!parsedPattern && registration.pattern !== 'system') {
      this.logger.warn('websocket.register_room.invalid_pattern', { pattern: registration.pattern });
      return;
    }

    this.roomPolicyRegistry.register(registration);
  }

  /**
   * Initializes the WebSocket server and sets up connection handlers.
   * @param redisConnection - Shared Redis connection used for the cross-pod adapter.
   *                          Required in production; optional otherwise.
   */
  public initiateWebSocket(redisConnection?: Redis): void {
    const config = Config.get();
    if (this.connectionHandlerRegistered) {
      this.logger.trace('websocket.connection_handler_already_registered');
      return;
    }

    const port = config.websocket.port;

    if (config.app.isProduction) {
      if (!redisConnection) {
        throw new ConfigurationError('Redis connection is required for WebSocket adapter in production');
      }
      this.setupAdapter(redisConnection);
    }

    if (!this.server.listening) {
      this.server.listen(port, () => {
        this.logger.info('websocket.listening', { port });
      });
      // EADDRINUSE is only a warning, e.g. in tests where the port may already be in use.
      this.server.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE') {
          this.logger.warn('websocket.port_in_use', { port });
        } else {
          this.logger.error('websocket.server.failed', error);
        }
      });
    } else {
      this.logger.trace('websocket.already_listening', { port });
    }

    // Authenticate before allowing any socket events to race it.
    this.io.use((client, next) => {
      void this.handleAuthentication(client)
        .then(() => next())
        .catch(() => next());
    });

    this.io.on('connection', (client: Socket) => {
      this.setupConnectionHandlers(client);
    });
    this.connectionHandlerRegistered = true;
  }

  private async handleAuthentication(client: Socket): Promise<void> {
    const auth = client.handshake.auth as Record<string, unknown> | undefined;
    const authToken = auth?.token;
    const tokenFromAuth = typeof authToken === 'string' ? authToken : undefined;

    const tokenQuery = client.handshake.query.token;
    // Normalize token: Socket.IO query params can be string | string[] | undefined
    const tokenFromQuery = typeof tokenQuery === 'string'
      ? tokenQuery
      : (Array.isArray(tokenQuery) ? tokenQuery[0] : undefined);

    const tokenString = tokenFromAuth ?? tokenFromQuery;
    
    if (!tokenString) {
      this.logger.trace('websocket.client_connected', { clientId: client.id, authenticated: false });
      return;
    }

    if (!tokenFromAuth && tokenFromQuery) {
      this.logger.debug('websocket.query_token_deprecated');
    }

    try {
      const token = await this.tokenHandler.verifyToken(tokenString);
      if (await new PointOfSaleService().isTokenRevoked(token)) {
        this.logger.warn('websocket.client_authentication_revoked', { clientId: client.id, userId: token.user.id });
        return;
      }
      const user = await this.loadAllowedUser(token.user.id);

      if (user) {
        client.data.user = user;
        client.data.token = token;
        this.logger.trace('websocket.client_connected', { clientId: client.id, authenticated: true, userId: user.id });
      } else {
        this.logger.warn('websocket.client_authentication_invalid_user', { clientId: client.id, userId: token.user.id });
      }
    } catch (error) {
      this.logger.trace('websocket.client_authentication_failed', { clientId: client.id }, error);
    }
  }

  private setupConnectionHandlers(client: Socket): void {
    client.on('subscribe', (room: unknown, ack?: unknown) => {
      void this.handleSubscribe(client, room, ack);
    });

    client.on('unsubscribe', (room: unknown) => {
      this.handleUnsubscribe(client, room);
    });

    client.on('subscribe-qr-session', (sessionId: unknown, ack?: unknown) => {
      void this.handleQRSessionSubscribe(client, sessionId, ack);
    });

    client.on('unsubscribe-qr-session', (sessionId: unknown) => {
      this.handleQRSessionUnsubscribe(client, sessionId);
    });
  }

  private acknowledgeSubscription(ack: unknown, result: SubscriptionResult): void {
    if (typeof ack === 'function') {
      // `ack` comes from the client; only the socket.io callback function shape is safe to call.
      (ack as (result: SubscriptionResult) => void)(result);
    }
  }

  private async handleSubscribe(client: Socket, room: unknown, ack?: unknown): Promise<void> {
    try {
      if (typeof room !== 'string') {
        this.acknowledgeSubscription(ack, {
          ok: false, room: null, code: 'INVALID_ROOM', message: 'Room must be a string.',
        });
        return;
      }

      // The system room is public and does not require authentication.
      if (room === SYSTEM_ROOM) {
        this.logger.trace('websocket.room_join', { clientId: client.id, room });
        await client.join(room);
        this.acknowledgeSubscription(ack, { ok: true, room });
        await this.handleSystemRoomSubscription();
        return;
      }

      const registration = this.roomPolicyRegistry.findRegistration(room);

      if (!registration) {
        this.logger.warn('websocket.room_subscription_rejected', { clientId: client.id, room, reason: 'unregistered' });
        this.acknowledgeSubscription(ack, {
          ok: false, room, code: 'ROOM_NOT_FOUND', message: 'Room not found or not registered.',
        });
        return;
      }

      const socketData = client.data as Partial<SocketData>;
      let refusal: RoomRemovalCode | undefined;
      try {
        refusal = await this.getRoomRefusal(socketData, room, registration);
      } catch (error) {
        this.logger.error('websocket.subscribe.policy_failed', { clientId: client.id, userId: socketData.user?.id, room }, error);
        this.acknowledgeSubscription(ack, {
          ok: false, room, code: 'INTERNAL_ERROR', message: 'Failed to check room authorization.',
        });
        return;
      }

      if (refusal !== undefined) {
        const reason = refusal === 'UNAUTHENTICATED' ? 'unauthenticated' : 'policy';
        if (socketData.user) {
          this.logger.warn('websocket.room_subscription_rejected', {
            clientId: client.id, userId: socketData.user.id, room, reason,
          });
        } else {
          this.logger.warn('websocket.room_subscription_rejected', { clientId: client.id, room, reason });
        }
        this.acknowledgeSubscription(ack, refusal === 'UNAUTHENTICATED'
          ? { ok: false, room, code: 'UNAUTHENTICATED', message: 'Authentication required for this room.' }
          : { ok: false, room, code: 'FORBIDDEN', message: 'Unauthorized to subscribe to this room.' });
        return;
      }

      this.logger.trace('websocket.room_join', { clientId: client.id, room });
      await client.join(room);
      this.acknowledgeSubscription(ack, { ok: true, room });
    } catch (error) {
      const roomName = typeof room === 'string' ? room : null;
      this.logger.error('websocket.subscribe.failed', { clientId: client.id, room: roomName }, error);
      this.acknowledgeSubscription(ack, {
        ok: false, room: roomName, code: 'INTERNAL_ERROR', message: 'Failed to subscribe to the room.',
      });
    }
  }

  /**
   * Broadcasts the current maintenance mode status to all clients in the system room.
   */
  private async handleSystemRoomSubscription(): Promise<void> {
    try {
      const maintenanceMode = await ServerSettingsStore.getInstance().getSettingFromDatabase('maintenanceMode') as boolean;
      this.emitMaintenanceMode(maintenanceMode);
    } catch (error) {
      this.logger.error('websocket.get_maintenance_mode.failed', error);
    }
  }

  private handleUnsubscribe(client: Socket, room: unknown): void {
    // Logging a deeply nested value can throw, and an error thrown in a socket listener stops the process.
    if (typeof room !== 'string') return;

    this.logger.trace('websocket.room_leave', { clientId: client.id, room });
    void client.leave(room);
  }

  /**
   * Only a socket authenticated as the point of sale that started the session may join,
   * and only while the session is pending, because the room receives the confirming
   * user's token.
   */
  private async handleQRSessionSubscribe(client: Socket, sessionId: unknown, ack?: unknown): Promise<void> {
    let room: string | null = null;
    try {
      this.logger.trace('websocket.qr_session_subscribe', { clientId: client.id });
      if (typeof sessionId !== 'string') {
        this.acknowledgeSubscription(ack, {
          ok: false, room: null, code: 'INVALID_ROOM', message: 'QR session id must be a string.',
        });
        return;
      }
      room = `qr-session-${sessionId}`;

      const socketData = client.data as Partial<SocketData>;
      if (!socketData.user) {
        this.acknowledgeSubscription(ack, {
          ok: false,
          room,
          code: 'UNAUTHENTICATED',
          message: 'QR session subscription requires an authenticated point of sale.',
        });
        return;
      }

      if (!(await this.isSocketAuthValid(socketData))) {
        this.logger.warn('websocket.qr_session_subscribe_rejected', {
          clientId: client.id, userId: socketData.user.id, reason: 'expired_or_revoked',
        });
        this.acknowledgeSubscription(ack, {
          ok: false,
          room,
          code: 'UNAUTHENTICATED',
          message: 'QR session subscription requires an authenticated point of sale.',
        });
        return;
      }

      const qr = await new QRService().get(sessionId);
      if (!qr || qr.status !== QRAuthenticatorStatus.PENDING || qr.pointOfSale.user.id !== socketData.user.id) {
        this.logger.warn('websocket.qr_session_subscribe_rejected', { clientId: client.id, userId: socketData.user.id });
        this.acknowledgeSubscription(ack, {
          ok: false, room, code: 'ROOM_NOT_FOUND', message: 'QR session not found.',
        });
        return;
      }

      await client.join(room);
      this.acknowledgeSubscription(ack, { ok: true, room });
    } catch (error) {
      this.logger.error('websocket.qr_session_subscribe.failed', { clientId: client.id }, error);
      this.acknowledgeSubscription(ack, {
        ok: false,
        room,
        code: 'INTERNAL_ERROR',
        message: 'Failed to subscribe to the QR session.',
      });
    }
  }

  private handleQRSessionUnsubscribe(client: Socket, sessionId: unknown): void {
    // Converting an object to a string can throw, and an error thrown in a socket listener stops the process.
    if (typeof sessionId !== 'string') return;

    this.logger.trace('websocket.qr_session_unsubscribe', { clientId: client.id });
    void client.leave(`qr-session-${sessionId}`);
  }

  /**
   * Emits a QR confirmation event to all clients subscribed to the QR session.
   * @param qr - The QR authenticator containing the session ID.
   * @param token - The authentication response token to send.
   */
  public async emitQRConfirmed(qr: QRAuthenticator, token: AuthenticationResponse): Promise<void> {
    this.logger.info('websocket.emit_qr_confirmed', { userId: token.user.id ?? 'unknown' });
    const room = `qr-session-${qr.sessionId}`;
    // The event carries a login token, so only sockets whose own login is still valid get it.
    const sockets = await this.io.in(room).fetchSockets();
    await Promise.all(sockets.map(async (socket) => {
      if (await this.isSocketAuthValid(socket.data as Partial<SocketData>)) {
        socket.emit('qr-confirmed', { sessionId: qr.sessionId, token });
      } else {
        this.removeFromRoom(socket, room, 'UNAUTHENTICATED');
      }
    }));
  }

  /**
   * Sockets stay connected after their token expires, so every check must ask.
   */
  private static isTokenExpired(token: JsonWebToken): boolean {
    return token.exp !== undefined && token.exp * 1000 <= Date.now();
  }

  /**
   * Returns the current record of a user, or undefined when they may not use the websocket:
   * they do not exist, are deleted, or are an inactive local admin.
   */
  private async loadAllowedUser(userId: number): Promise<User | undefined> {
    const user = await new UserService().getSingleUser(userId, { allowPos: true });
    return user?.type === UserType.LOCAL_ADMIN && !user.active ? undefined : user;
  }

  private async isSocketAuthValid({ user, token }: Partial<SocketData>): Promise<boolean> {
    if (!user || !token || WebSocketService.isTokenExpired(token)) return false;
    if (await new PointOfSaleService().isTokenRevoked(token)) return false;
    return !!(await this.loadAllowedUser(user.id));
  }

  /**
   * Sends maintenance mode status to all clients in the system room.
   */
  public emitMaintenanceMode(enabled: boolean): void {
    this.logger.info('websocket.emit_maintenance_mode', { enabled, room: SYSTEM_ROOM });
    this.io.sockets.in(SYSTEM_ROOM).emit('maintenance-mode', enabled);
  }

  /**
   * Emits an event to the appropriate rooms using the event registry.
   * @param eventType - The event type (e.g., "transaction:created").
   * @param eventData - The payload passed to the event resolver, guards and sockets.
   */
  public async emit<T>(eventType: string, eventData: T): Promise<void> {
    const handler = this.eventRegistry.getHandler(eventType);
    if (!handler) {
      this.logger.warn('websocket.emit.no_handler', { eventType });
      return;
    }

    const resolvedRooms = handler.resolver(eventData);
    const roomsToEmit = new Set<string>();

    for (const resolvedRoom of resolvedRooms) {
      const parsedRoom = parseRoom(resolvedRoom.roomName);
      if (!parsedRoom) {
        this.logger.warn('websocket.emit.invalid_room', { eventType, room: resolvedRoom.roomName });
        continue;
      }

      if (await handler.guard(eventData, parsedRoom)) {
        roomsToEmit.add(resolvedRoom.roomName);
      }
    }

    this.logger.trace('websocket.emit', { eventType, rooms: Array.from(roomsToEmit) });
    const freshAuths = new Map<number, Promise<FreshUserAuth | null>>();
    for (const room of roomsToEmit) {
      await this.emitToRoom(room, eventType, eventData, freshAuths);
    }
  }

  /**
   * Loads the user's current record, role names, and organ memberships, or null
   * when they may not use the websocket (see {@link loadAllowedUser}).
   * Room policies check this instead of the token the socket connected with, so
   * a role or organ membership that was removed after the socket connected does
   * not grant access.
   * @param userId - the authenticated user's id.
   */
  private async loadFreshUserAuth(userId: number): Promise<FreshUserAuth | null> {
    const user = await this.loadAllowedUser(userId);
    if (!user) return null;
    const organs = await this.roleManager.getUserOrgans(user);
    const froles = await this.roleManager.getRoles(user, false, organs);
    const roles = froles.filter((r) => r).map((r) => r.name);
    return { user, roles, organs };
  }

  /**
   * Returns why the socket may not subscribe to the room, or undefined when its login
   * is valid and the room policy allows it. A missing, expired or revoked login, or a user
   * that is no longer allowed, is unauthenticated; a policy refusal is forbidden.
   * @param socketData - the data of the socket, which is empty after a refused login.
   * @param room - the room name.
   * @param registration - the pattern and policy that match the room.
   * @param freshAuths - the fresh user auth per user id that is already loaded; a missing one is added.
   * @throws When loading the current user or running the policy fails.
   */
  private async getRoomRefusal(
    socketData: Partial<SocketData>,
    room: string,
    registration: RoomRegistration,
    freshAuths = new Map<number, Promise<FreshUserAuth | null>>(),
  ): Promise<RoomRemovalCode | undefined> {
    const { user, token } = socketData;
    if (!user || !token) return 'UNAUTHENTICATED';
    if (WebSocketService.isTokenExpired(token)) return 'UNAUTHENTICATED';
    if (await new PointOfSaleService().isTokenRevoked(token)) return 'UNAUTHENTICATED';

    let loading = freshAuths.get(user.id);
    if (!loading) {
      loading = this.loadFreshUserAuth(user.id);
      freshAuths.set(user.id, loading);
    }
    const auth = await loading;
    if (!auth) return 'UNAUTHENTICATED';

    const allowed = await registration.policy({
      user: auth.user,
      // The other claims, such as posId and exp, belong to the socket's own login.
      token: { ...token, ...auth },
      room,
      parsedRoom: parseRoom(room) || undefined,
    });
    return allowed ? undefined : 'FORBIDDEN';
  }

  /**
   * Removes a socket from a room and tells it why, as its own login may still be
   * valid while the room policy refuses it. Only touches the RemoteSocket API.
   * @param socket - the socket to remove.
   * @param room - the room to leave.
   * @param code - whether the login is no longer valid or the policy refuses the room.
   */
  private removeFromRoom(
    socket: RemoteSocket<DefaultEventsMap, unknown>,
    room: string,
    code: RoomRemovalCode,
  ): void {
    const userId = (socket.data as Partial<SocketData> | undefined)?.user?.id;
    this.logger.info('websocket.room_revoked', { clientId: socket.id, userId, room });
    socket.leave(room);
    const event: RoomRemovedEvent = { room, code };
    socket.emit('room:removed', event);
  }

  /**
   * Emits an event to a room. The policy of the room is checked
   * again for every socket in it, because a socket joins once but its user's
   * roles can change afterwards. A socket that fails the policy is removed from
   * the room instead of receiving the event; a policy error sends nothing and
   * leaves the socket in place.
   * @param room - the room name.
   * @param eventType - name of the socket event that clients listen for.
   * @param eventData - payload to send, the same for every socket.
   * @param freshAuths - the fresh user auth per user id, shared between rooms of one emit.
   */
  private async emitToRoom<T>(
    room: string, eventType: string, eventData: T, freshAuths: Map<number, Promise<FreshUserAuth | null>>,
  ): Promise<void> {
    const registration = this.roomPolicyRegistry.findRegistration(room);
    if (!registration) {
      this.io.to(room).emit(eventType, eventData);
      return;
    }

    const sockets = await this.io.in(room).fetchSockets();
    await Promise.all(sockets.map(async (socket) => {
      let refusal: RoomRemovalCode | undefined;
      try {
        refusal = await this.getRoomRefusal(socket.data as Partial<SocketData>, room, registration, freshAuths);
      } catch (error) {
        this.logger.error('websocket.emit.policy_failed', { room, clientId: socket.id }, error);
        return;
      }

      if (refusal === undefined) {
        socket.emit(eventType, eventData);
      } else {
        this.removeFromRoom(socket, room, refusal);
      }
    }));
  }

  public static async emitTaskUpdated(task: TaskResponse): Promise<void> {
    // Cron also enqueues notifications, but only API processes host sockets.
    await this.instance?.emit('task:updated', task);
  }

  public async emitTransactionCreated(transaction: TransactionResponse): Promise<void> {
    await this.emit('transaction:created', transaction);
  }

  public async emitTransactionUpdated(transaction: TransactionResponse): Promise<void> {
    await this.emit('transaction:updated', transaction);
  }

  public async emitTransactionDeleted(transaction: TransactionDeletedResponse): Promise<void> {
    await this.emit('transaction:deleted', transaction);
  }

  public async emitTransactionReassigned(transaction: TransactionReassignedResponse): Promise<void> {
    await this.emit('transaction:reassigned', transaction);
  }

  /**
   * Emits a terminal payment's new state to the room scoped to that payment.
   *
   * Callers must only emit after the database transaction that changed the
   * state has committed. A subscriber acts on `paid` by clearing the cart, so
   * reporting a state that later rolls back would lose a sale.
   */
  public async emitTerminalPaymentUpdated(terminalPayment: TerminalPaymentResponse): Promise<void> {
    await this.emit('terminal_payment:updated', terminalPayment);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async emitQRConfirmed(qr: QRAuthenticator, token: AuthenticationResponse): Promise<void> {
    await this.getInstance().emitQRConfirmed(qr, token);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static emitMaintenanceMode(enabled: boolean): void {
    this.getInstance().emitMaintenanceMode(enabled);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async emitTransactionCreated(transaction: TransactionResponse): Promise<void> {
    await this.getInstance().emitTransactionCreated(transaction);
  }

  /**
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async emitTransactionUpdated(transaction: TransactionResponse): Promise<void> {
    await this.getInstance().emitTransactionUpdated(transaction);
  }

  /**
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async emitTransactionDeleted(transaction: TransactionDeletedResponse): Promise<void> {
    await this.getInstance().emitTransactionDeleted(transaction);
  }

  /**
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async emitTransactionReassigned(transaction: TransactionReassignedResponse): Promise<void> {
    await this.getInstance().emitTransactionReassigned(transaction);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async emitTerminalPaymentUpdated(terminalPayment: TerminalPaymentResponse): Promise<void> {
    await this.getInstance().emitTerminalPaymentUpdated(terminalPayment);
  }

  /**
   * Closes the WebSocket server and cleans up resources.
   * @returns Promise that resolves when the server is closed.
   */
  public async close(): Promise<void> {
    try {
      if (this.server.listening) {
        // Closes the HTTP server too.
        await this.io.close();
        this.logger.info('websocket.closed');
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ERR_SERVER_NOT_RUNNING') {
        this.logger.info('websocket.closed');
      } else {
        this.logger.error('websocket.close.failed', err);
      }
    } finally {
      if (this.subClient) {
        await this.subClient.quit();
        this.subClient = undefined;
      }
    }
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws ConfigurationError if WebSocketService has not been initialized.
   */
  public static async close(): Promise<void> {
    await this.getInstance().close();
  }
}
