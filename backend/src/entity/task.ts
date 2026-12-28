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

import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import Config from '../config';
import BaseEntity from './base-entity';
import User from './user/user';
import type { NotificationChannels } from './notifications/user-notification-preference';
import type { NotificationTypes } from '../notifications/notification-types';

// A full sync can exceed MariaDB's 64 KiB TEXT limit.
const largeText = Config.get().database.isSqlite ? 'text' : 'longtext';

export enum TaskStatus {
  Pending = 'pending',
  Processing = 'processing',
  Completed = 'completed',
  Failed = 'failed',
}

export enum TaskType {
  SendNotification = 'send-notification',
  UserSyncPreview = 'user-sync-preview',
  NightlyUserSync = 'nightly-user-sync',
}

export interface TaskProgress {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  /** Targets that a rate-limited source could not check. They also count as one of the outcomes. */
  unchecked: number;
}

export interface TaskNotification {
  type: NotificationTypes;
  channel: NotificationChannels;
  recipientId: number;
}

@Entity()
@Index(['status', 'availableAt', 'id'])
export default class Task extends BaseEntity {
  @Column({ type: 'varchar', length: 64 })
  public type: TaskType;

  @Column({ type: 'varchar', length: 16 })
  public status: TaskStatus;

  @Column()
  public attempts: number;

  /** The next attempt for pending tasks, or the end of the current lease. */
  @Column({ type: 'datetime', nullable: true })
  public availableAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  public startedAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  public finishedAt: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  public lastError: 'DELIVERY_FAILED' | 'LEASE_EXPIRED' | 'SYNC_FAILED' | null;

  @Column({ type: 'simple-json', nullable: true })
  public progress: TaskProgress | null;

  @Column({ type: largeText, nullable: true, select: false })
  public result: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true, select: false })
  public lease: string | null;

  /** A reservation for work that must stay unique even while waiting for manual retry. */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 128, nullable: true, select: false })
  public reservation: string | null;

  @Column({ type: largeText, nullable: true, select: false })
  public payload: string | null;

  // The payload is removed on completion. These fields stay, so operators can still see what was sent.
  @Column({ type: 'varchar', length: 64, nullable: true })
  public notificationType: NotificationTypes | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  public notificationChannel: NotificationChannels | null;

  @Column({ type: 'integer', nullable: true })
  public recipientId: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'recipientId' })
  public recipient?: User | null;
}
