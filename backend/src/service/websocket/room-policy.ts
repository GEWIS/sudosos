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

import User from '../../entity/user/user';
import JsonWebToken from '../../authentication/json-web-token';
import { ParsedRoom, matchesRoomPattern } from './room-parser';

/**
 * WebSocket request context similar to RequestWithToken but for WebSocket connections.
 */
export interface WebSocketRequestContext {
  user: User;
  token: JsonWebToken;
  room: string;
  parsedRoom?: ParsedRoom;
}

/**
 * Policy function for room authorization.
 * Similar to PolicyImplementation but for WebSocket rooms.
 */
export type RoomPolicy = (context: WebSocketRequestContext) => Promise<boolean>;

export interface RoomRegistration {
  /**
   * Room pattern (e.g., "pos:{id}:transactions" or exact match like "system").
   * Supports patterns with {id} placeholder.
   */
  pattern: string;
  policy: RoomPolicy;
}

export class RoomPolicyRegistry {
  private registrations: RoomRegistration[] = [];

  register(registration: RoomRegistration): void {
    this.registrations.push(registration);
  }

  /**
   * Returns the first registration whose pattern matches the room, or undefined if none do.
   */
  findRegistration(room: string): RoomRegistration | undefined {
    return this.registrations.find(reg => matchesRoomPattern(reg.pattern, room));
  }
}
