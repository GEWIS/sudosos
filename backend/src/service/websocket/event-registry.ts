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

import { EventGuard } from './event-guards';

export interface ResolvedRoom {
  /**
   * The room name (e.g., "pos:123:transactions").
   */
  roomName: string;
  /**
   * The entity ID extracted from event data, or null for global rooms.
   */
  entityId: number | null;
}

/**
 * Extracts all potential room information from event data.
 * Returns an array of all rooms that this event could potentially be emitted to.
 * The guard will then filter which rooms actually receive the event.
 * @param eventData - Payload of the event being emitted; its shape depends on the event type.
 * @returns Array of resolved rooms, or empty array if no rooms match.
 */
export type RoomResolver<T = any> = (eventData: T) => ResolvedRoom[];

export interface EventHandler<T = any> {
  resolver: RoomResolver<T>;
  /**
   * Filters which rooms should actually receive the event.
   * Only called for rooms returned by the resolver.
   */
  guard: EventGuard<T>;
}

export class EventRegistry {
  private handlers = new Map<string, EventHandler>();

  register<T>(eventType: string, handler: EventHandler<T>): void {
    this.handlers.set(eventType, handler);
  }

  /**
   * Returns the handler for an event type, or `undefined` if none is registered.
   */
  getHandler(eventType: string): EventHandler | undefined {
    return this.handlers.get(eventType);
  }
}
