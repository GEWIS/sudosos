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

import log4js from 'log4js';
import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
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
import { TransactionResponse } from '../controller/response/transaction-response';
import { TerminalPaymentResponse } from '../controller/response/terminal-payment-response';
import { parseRoom } from './websocket/room-parser';
import {
  RoomPolicyRegistry,
  RoomRegistration,
  WebSocketRequestContext,
} from './websocket/room-policy';
import { InPosGuard, ForUserGuard, ForTerminalPaymentGuard } from './websocket/event-guards';
import { EventRegistry, ResolvedRoom } from './websocket/event-registry';
import { getPointOfSaleRelation } from './websocket/pos-relation-helper';
import { getTerminalPaymentRelation } from './websocket/terminal-payment-relation-helper';
import RoleManager from '../rbac/role-manager';
import Config from '../config';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { ConfigurationError } from '../errors';

const SYSTEM_ROOM = 'system';

interface SocketData {
  user: User;
  token: JsonWebToken;
}

interface FreshUserAuth {
  user: User;
  roles: string[];
  organs: User[];
}

/**
 * Options for WebSocketService constructor.
 */
export interface WebSocketServiceOptions {
  tokenHandler: TokenHandler;
  roleManager: RoleManager;
}

/**
 * This is the module page of the websocket-service.
 *
 * @module websocket
 */
export default class WebSocketService {

  private static instance: WebSocketService | null = null;

  public readonly server = createServer();

  public readonly io = new Server(this.server);

  public readonly logger = log4js.getLogger('WebSocket');

  private readonly tokenHandler: TokenHandler;

  private readonly roleManager: RoleManager;

  private readonly roomPolicyRegistry: RoomPolicyRegistry = new RoomPolicyRegistry();

  private readonly eventRegistry: EventRegistry = new EventRegistry();

  private connectionHandlerRegistered: boolean = false;

  private subClient: Redis | undefined;

  /**
   * Creates a new WebSocketService instance.
   * @param options - The service options.
   */
  constructor(options: WebSocketServiceOptions) {
    this.tokenHandler = options.tokenHandler;
    this.roleManager = options.roleManager;
    applyConfiguredLogLevel(this.logger);
    this.initializeRoomsAndHandlers();
    WebSocketService.instance = this;
  }

  /**
   * Gets the singleton instance of WebSocketService.
   * @returns The WebSocketService instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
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
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static get io(): Server {
    return this.getInstance().io;
  }

  /**
   * Static getter for backward compatibility with tests.
   * @returns The logger instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static get logger(): log4js.Logger {
    return this.getInstance().logger;
  }

  /**
   * Static getter for backward compatibility with tests.
   * @returns The HTTP server instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static get server(): ReturnType<typeof createServer> {
    return this.getInstance().server;
  }

  /**
   * Static method for backward compatibility with tests.
   * Delegates to the singleton instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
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

  /**
   * Initializes room registrations and event handlers.
   */
  private initializeRoomsAndHandlers(): void {
    // Register POS transaction rooms
    this.registerRoom({
      pattern: 'pos:{id}:transactions',
      policy: async (context) => {
        const posId = context.parsedRoom?.entityId;
        if (!posId) return false;
        
        const relation = await getPointOfSaleRelation(
          context.user.id,
          context.token,
          posId,
        );
        return this.roleManager.can(
          context.token.roles,
          'get',
          relation,
          'Transaction',
          ['*'],
        );
      },
    });

    // Register user transaction rooms
    this.registerRoom({
      pattern: 'user:{id}:transactions',
      policy: async (context) => {
        const userId = context.parsedRoom?.entityId;
        if (!userId) return false;

        const relation = context.user.id === userId ? 'own' : 'all';
        return this.roleManager.can(
          context.token.roles,
          'get',
          relation,
          'Transaction',
          ['*'],
        );
      },
    });

    // Register global transaction room
    this.registerRoom({
      pattern: 'transactions:all',
      policy: async (context) => this.roleManager.can(
        context.token.roles,
        'get',
        'all',
        'Transaction',
        ['*'],
      ),
    });


    // Register transaction:created event handler
    this.eventRegistry.register<TransactionResponse>('transaction:created', {
      resolver: (transaction) => {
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
      },
      guard: async (transaction, roomContext) => {
        if (roomContext.isGlobal) return true;

        switch (roomContext.entityType) {
          case 'pos':
            return InPosGuard(transaction, roomContext);
          case 'user':
            return ForUserGuard(transaction, roomContext);
          default:
            return false;
        }
      },
    });

    // Register per-terminal-payment rooms. These are scoped to a single payment
    // rather than to a point of sale, because a cancelled terminal payment no
    // longer references a transaction and therefore has no point of sale to
    // route updates by.
    this.registerRoom({
      pattern: 'terminal_payment:{id}:updates',
      policy: async (context) => {
        const terminalPaymentId = context.parsedRoom?.entityId;
        if (!terminalPaymentId) return false;

        const relation = await getTerminalPaymentRelation(context.user.id, terminalPaymentId);
        return this.roleManager.can(
          context.token.roles,
          'get',
          relation,
          'TerminalPayment',
          ['*'],
        );
      },
    });

    // Register terminal_payment:updated event handler
    this.eventRegistry.register<TerminalPaymentResponse>('terminal_payment:updated', {
      resolver: (terminalPayment) => [{
        roomName: `terminal_payment:${terminalPayment.id}:updates`,
        entityId: terminalPayment.id,
      }],
      guard: async (terminalPayment, roomContext) => ForTerminalPaymentGuard(terminalPayment, roomContext),
    });
  }

  /**
   * Registers a room with its policy.
   * @param registration - The room registration.
   */
  public registerRoom(registration: RoomRegistration): void {
    // Validate pattern can be parsed (for patterns with {id}, this ensures they're valid)
    const parsedPattern = parseRoom(registration.pattern);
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
    // Prevent multiple initializations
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

    // Only start listening if not already listening
    if (!this.server.listening) {
      this.server.listen(port, () => {
        this.logger.info('websocket.listening', { port });
      });
      // Handle EADDRINUSE error gracefully (e.g., in tests where port might already be in use)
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

    // Register connection handler only once
    this.io.on('connection', (client: Socket) => {
      this.setupConnectionHandlers(client);
    });
    this.connectionHandlerRegistered = true;
  }

  /**
   * Authenticates a client connection using the provided token.
   * @param client - The socket client to authenticate.
   */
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
      const user = await new UserService().getSingleUser(token.user.id, { allowPos: true });

      if (user && !(user.type === UserType.LOCAL_ADMIN && !user.active)) {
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

  /**
   * Sets up all event handlers for a client connection.
   * @param client - The socket client to set up handlers for.
   */
  private setupConnectionHandlers(client: Socket): void {
    client.on('subscribe', async (room: unknown) => {
      await this.handleSubscribe(client, room);
    });

    client.on('unsubscribe', (room: string) => {
      this.handleUnsubscribe(client, room);
    });

    client.on('subscribe-qr-session', async (sessionId: unknown) => {
      try {
        await this.handleQRSessionSubscribe(client, sessionId);
      } catch (error) {
        this.logger.error('websocket.qr_session_subscribe.failed', { clientId: client.id }, error);
        client.emit('error', { message: 'Failed to subscribe to the QR session.' });
      }
    });

    client.on('unsubscribe-qr-session', (sessionId: string) => {
      this.handleQRSessionUnsubscribe(client, sessionId);
    });
  }

  /**
   * Handles room subscription requests with authorization checks.
   * @param client - The socket client requesting subscription.
   * @param room - The room name to subscribe to.
   */
  private async handleSubscribe(client: Socket, room: unknown): Promise<void> {
    if (typeof room !== 'string') {
      client.emit('error', { message: 'Room must be a string.' });
      return;
    }

    // Public rooms don't require authentication
    if (room === SYSTEM_ROOM) {
      this.logger.trace('websocket.room_join', { clientId: client.id, room });
      await client.join(room);
      await this.handleSystemRoomSubscription();
      return;
    }

    // Find room registration
    const registration = this.roomPolicyRegistry.findRegistration(room);
    
    if (!registration) {
      this.logger.warn('websocket.room_subscription_rejected', { clientId: client.id, room, reason: 'unregistered' });
      client.emit('error', { message: 'Room not found or not registered.' });
      return;
    }

    const socketData = client.data as Partial<SocketData>;
    
    // Check if authentication is required (room has a policy)
    if (registration.policy) {
      if (!socketData.user || !socketData.token) {
        this.logger.warn('websocket.room_subscription_rejected', { clientId: client.id, room, reason: 'unauthenticated' });
        client.emit('error', { message: 'Authentication required for this room.' });
        return;
      }

      // Check policy
      let authorized = false;
      try {
        authorized = await this.isAuthorizedForRoom(socketData as SocketData, room, registration);
      } catch (error) {
        this.logger.error('websocket.subscribe.policy_failed', {
          clientId: client.id, userId: socketData.user.id, room,
        }, error);
        client.emit('error', { message: 'Failed to check room authorization.' });
        return;
      }
      if (!authorized) {
        this.logger.warn('websocket.room_subscription_rejected', {
          clientId: client.id, userId: socketData.user.id, room, reason: 'policy',
        });
        client.emit('error', { message: 'Unauthorized to subscribe to this room.' });
        return;
      }
    }

    this.logger.trace('websocket.room_join', { clientId: client.id, room });
    void client.join(room);
  }

  /**
   * Handles system room subscription by sending current maintenance mode status.
   */
  private async handleSystemRoomSubscription(): Promise<void> {
    try {
      const maintenanceMode = await ServerSettingsStore.getInstance().getSettingFromDatabase('maintenanceMode') as boolean;
      this.emitMaintenanceMode(maintenanceMode);
    } catch (error) {
      this.logger.error('websocket.get_maintenance_mode.failed', error);
    }
  }

  /**
   * Handles room unsubscription requests.
   * @param client - The socket client requesting unsubscription.
   * @param room - The room name to unsubscribe from.
   */
  private handleUnsubscribe(client: Socket, room: string): void {
    this.logger.trace('websocket.room_leave', { clientId: client.id, room });
    void client.leave(room);
  }

  /**
   * Handles QR session subscription requests. Only a socket authenticated as the point of sale
   * that started the session may join, and only while the session is pending, because the
   * room receives the confirming user's token.
   * @param client - The socket client requesting subscription.
   * @param sessionId - The QR session ID to subscribe to.
   */
  private async handleQRSessionSubscribe(client: Socket, sessionId: unknown): Promise<void> {
    this.logger.trace('websocket.qr_session_subscribe', { clientId: client.id });
    const socketData = client.data as Partial<SocketData>;
    if (typeof sessionId !== 'string' || !socketData.user) {
      client.emit('error', { message: 'QR session subscription requires an authenticated point of sale.' });
      return;
    }

    if (!(await this.isSocketAuthValid(socketData))) {
      this.logger.warn('websocket.qr_session_subscribe_rejected', { clientId: client.id, userId: socketData.user.id, reason: 'expired' });
      client.emit('error', { message: 'QR session subscription requires an authenticated point of sale.' });
      return;
    }

    const qr = await new QRService().get(sessionId);
    if (!qr || qr.status !== QRAuthenticatorStatus.PENDING || qr.pointOfSale.user.id !== socketData.user.id) {
      this.logger.warn('websocket.qr_session_subscribe_rejected', { clientId: client.id, userId: socketData.user.id });
      client.emit('error', { message: 'QR session not found.' });
      return;
    }

    await client.join(`qr-session-${sessionId}`);
  }

  /**
   * Handles QR session unsubscription requests.
   * @param client - The socket client requesting unsubscription.
   * @param sessionId - The QR session ID to unsubscribe from.
   */
  private handleQRSessionUnsubscribe(client: Socket, sessionId: string): void {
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
        this.logger.info('websocket.room_revoked', { clientId: socket.id, userId: socket.data?.user?.id, room });
        void socket.leave(room);
      }
    }));
  }

  /**
   * Sockets stay connected after their token expires, so every check must ask.
   */
  private static isTokenExpired(token: JsonWebToken): boolean {
    return token.exp !== undefined && token.exp * 1000 <= Date.now();
  }

  private async isSocketAuthValid(socketData: Partial<SocketData>): Promise<boolean> {
    if (!socketData.user || !socketData.token || WebSocketService.isTokenExpired(socketData.token)) return false;
    const user = await new UserService().getSingleUser(socketData.user.id, { allowPos: true });
    return !!user && !(user.type === UserType.LOCAL_ADMIN && !user.active);
  }

  /**
   * Sends maintenance mode status to all clients in the system room.
   * @param enabled - Whether maintenance mode is enabled.
   */
  public emitMaintenanceMode(enabled: boolean): void {
    this.logger.info('websocket.emit_maintenance_mode', { enabled, room: SYSTEM_ROOM });
    this.io.sockets.in(SYSTEM_ROOM).emit('maintenance-mode', enabled);
  }

  /**
   * Emits an event to the appropriate rooms using the event registry.
   * @param eventType - The event type (e.g., "transaction:created").
   * @param eventData - The event data to emit.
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
    const contexts = new Map<number, Promise<FreshUserAuth | null>>();
    for (const room of roomsToEmit) {
      await this.emitToRoom(room, eventType, eventData, contexts);
    }
  }

  /**
   * Loads the user's current record, role names, and organ memberships, or null
   * when the user no longer exists, is deleted, or is an inactive local admin.
   * Room policies check this instead of the token the socket connected with, so
   * a role or organ membership that was removed after the socket connected no
   * longer grants access.
   * @param userId - the authenticated user's id.
   */
  private async loadFreshUserAuth(userId: number): Promise<FreshUserAuth | null> {
    const user = await new UserService().getSingleUser(userId, { allowPos: true });
    if (!user || (user.type === UserType.LOCAL_ADMIN && !user.active)) return null;
    const organs = await this.roleManager.getUserOrgans(user);
    const froles = await this.roleManager.getRoles(user, false, organs);
    const roles = froles.filter((r) => r).map((r) => r.name);
    return { user, roles, organs };
  }

  /**
   * Combines a socket's own token claims (such as posId and exp) with the
   * user's freshly loaded user record, roles, and organ memberships.
   * @param socketData - the data of an authenticated socket.
   * @param auth - the freshly loaded user authorization state.
   */
  private buildFreshSocketData(socketData: SocketData, auth: FreshUserAuth): SocketData {
    return {
      user: auth.user,
      token: {
        ...socketData.token,
        user: auth.user,
        roles: auth.roles,
        organs: auth.organs,
      },
    };
  }

  /**
   * Check a room's policy for a socket against the socket user's current roles.
   * @param socketData - the data of an authenticated socket.
   * @param room - the room name.
   * @param registration - the room's registration.
   * @param userAuth - the user's fresh authorization state, when already resolved.
   */
  private async isAuthorizedForRoom(
    socketData: SocketData,
    room: string,
    registration: RoomRegistration,
    userAuth?: Promise<FreshUserAuth | null>,
  ): Promise<boolean> {
    if (!registration.policy) return true;
    if (WebSocketService.isTokenExpired(socketData.token)) return false;
    const auth = await (userAuth ?? this.loadFreshUserAuth(socketData.user.id));
    if (!auth) return false;
    const fresh = this.buildFreshSocketData(socketData, auth);
    const context: WebSocketRequestContext = {
      user: fresh.user,
      token: fresh.token,
      room,
      parsedRoom: parseRoom(room) || undefined,
    };
    return registration.policy(context);
  }

  /**
   * Emit an event to a room. For a room with a policy, the policy is checked
   * again for every socket in it, because a socket joins once but its user's
   * roles can change afterwards. A socket that no longer passes is removed from
   * the room instead of receiving the event.
   * @param room - the room name.
   * @param eventType - the event type.
   * @param eventData - the event data.
   * @param contexts - the fresh user auth per user id, shared between rooms of one emit.
   */
  private async emitToRoom<T>(
    room: string, eventType: string, eventData: T, contexts: Map<number, Promise<FreshUserAuth | null>>,
  ): Promise<void> {
    const registration = this.roomPolicyRegistry.findRegistration(room);
    if (!registration?.policy) {
      this.io.to(room).emit(eventType, eventData);
      return;
    }

    const sockets = await this.io.in(room).fetchSockets();
    await Promise.all(sockets.map(async (socket) => {
      const socketData = socket.data as Partial<SocketData>;
      let authorized = false;
      let policyError = false;
      if (socketData.user && socketData.token) {
        const userId = socketData.user.id;
        if (!contexts.has(userId)) contexts.set(userId, this.loadFreshUserAuth(userId));
        try {
          authorized = await this.isAuthorizedForRoom(
            socketData as SocketData, room, registration, contexts.get(userId),
          );
        } catch (error) {
          policyError = true;
          this.logger.error('websocket.emit.policy_failed', { room, clientId: socket.id }, error);
        }
      }

      if (authorized) {
        socket.emit(eventType, eventData);
      } else if (!policyError) {
        this.logger.info('websocket.room_revoked', { clientId: socket.id, userId: socketData.user?.id, room });
        void socket.leave(room);
      }
    }));
  }

  /**
   * Emits a transaction created event to the appropriate rooms.
   * @param transaction - The transaction response to emit.
   */
  public async emitTransactionCreated(transaction: TransactionResponse): Promise<void> {
    await this.emit('transaction:created', transaction);
  }

  /**
   * Emits a terminal payment's new state to the room scoped to that payment.
   *
   * Callers must only emit after the database transaction that changed the
   * state has committed. A subscriber acts on `paid` by clearing the cart, so
   * reporting a state that later rolls back would lose a sale.
   * @param terminalPayment - The terminal payment response to emit.
   */
  public async emitTerminalPaymentUpdated(terminalPayment: TerminalPaymentResponse): Promise<void> {
    await this.emit('terminal_payment:updated', terminalPayment);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static async emitQRConfirmed(qr: QRAuthenticator, token: AuthenticationResponse): Promise<void> {
    await this.getInstance().emitQRConfirmed(qr, token);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static emitMaintenanceMode(enabled: boolean): void {
    this.getInstance().emitMaintenanceMode(enabled);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static async emitTransactionCreated(transaction: TransactionResponse): Promise<void> {
    await this.getInstance().emitTransactionCreated(transaction);
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static async emitTerminalPaymentUpdated(terminalPayment: TerminalPaymentResponse): Promise<void> {
    await this.getInstance().emitTerminalPaymentUpdated(terminalPayment);
  }

  /**
   * Closes the WebSocket server and cleans up resources.
   * @returns Promise that resolves when the server is closed.
   */
  public async close(): Promise<void> {
    await this.closeServer();
    if (this.subClient) {
      await this.subClient.quit();
      this.subClient = undefined;
    }
  }

  private async closeServer(): Promise<void> {
    return new Promise<void>((resolve) => {
      if (!this.server.listening) {
        resolve();
        return;
      }

      void this.io.close(() => {
        // Socket.IO's close() already closes the underlying HTTP server,
        // but we check if it's still listening before trying to close it again
        if (this.server.listening) {
          this.server.close((err) => {
            if (err) {
              const nodeErr = err as NodeJS.ErrnoException;
              if (nodeErr.code !== 'ERR_SERVER_NOT_RUNNING') {
                this.logger.error('websocket.close.failed', err);
              } else {
                this.logger.info('websocket.closed');
              }
            } else {
              this.logger.info('websocket.closed');
            }
            resolve();
          });
        } else {
          // Server was already closed by io.close()
          this.logger.info('websocket.closed');
          resolve();
        }
      });
    });
  }

  /**
   * Static method for backward compatibility.
   * Delegates to the singleton instance.
   * @throws {ConfigurationError} if WebSocketService has not been initialized.
   */
  public static async close(): Promise<void> {
    await this.getInstance().close();
  }
}
