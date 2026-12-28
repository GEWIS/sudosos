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

import dinero from 'dinero.js';
import { EntityManager } from 'typeorm';
import { NotificationChannel } from './channels/abstract-channel';
import { NotificationTypes, NotificationTypeRegistry, TemplateOptions } from './notification-types';
import { EmailChannel } from './channels/mail-channel';
import User from '../entity/user/user';
import UserService from '../service/user-service';
import UserNotificationPreference, { NotificationChannels } from '../entity/notifications/user-notification-preference';
import NotificationLog from '../entity/notifications/notification-log';
import { NoNotificationChannelError, NotFoundError } from '../errors';
import { getConfiguredLogger } from '../helpers/logging';
import { AppDataSource } from '../database/app-data-source';
import TaskService, { Completion } from '../service/task-service';
import { TaskType } from '../entity/task';

interface NotificationPayload<P> {
  type: NotificationTypes;
  userId: number;
  params: P;
  /** Mail this address instead of the current one of the user, such as the address they just replaced. */
  recipient?: string;
}

interface Delivery extends NotificationPayload<TemplateOptions> {
  channel: NotificationChannels;
  email: string;
}

// JSON calls toJSON before the replacer. Inspect the original so DTO money and ISO strings stay plain.
function serialize(delivery: Delivery): string {
  return JSON.stringify(delivery, function (key, value) {
    const original = this[key];
    if (original instanceof Date) return { $date: original.toISOString() };
    if (typeof original?.getAmount === 'function') return { $dinero: original.toObject() };
    return value;
  });
}

function deserialize(payload: string): Delivery {
  return JSON.parse(payload, (_, value) => {
    if (value?.$date) return new Date(value.$date);
    if (value?.$dinero) return dinero(value.$dinero);
    return value;
  });
}

export default class Notifier {
  private static instance: Notifier;

  constructor(private channels: NotificationChannel<any, any, any>[]) {}

  static getInstance(): Notifier {
    this.instance ??= new Notifier([new EmailChannel()]);
    return this.instance;
  }

  /** True means a channel accepted durable work. Delivery happens outside the caller's transaction. */
  async notify<P extends TemplateOptions>(
    payload: NotificationPayload<P>, manager: EntityManager = AppDataSource.manager,
  ): Promise<boolean> {
    const { type, userId, recipient } = payload;
    const notification = NotificationTypeRegistry.get(type);
    if (!notification) return false;

    const user = await manager.findOne(User, UserService.getOptions({ id: userId, allowDeleted: true, allowPos: true }));
    if (!user) throw new NotFoundError('Could not find user');

    const preferences = await manager.find(UserNotificationPreference, {
      where: { userId, type, enabled: true }, select: { channel: true },
    });
    const enabled = new Set(preferences.map((p) => p.channel));
    if (notification.isMandatory) enabled.add(NotificationChannels.EMAIL);
    const channels = this.channels.filter((channel) => enabled.has(channel.name));
    if (!channels.length) {
      await manager.insert(NotificationLog, { user, handler: null, type });
      throw new NoNotificationChannelError('No channel found to send for.');
    }

    const tasks = new TaskService(manager);
    for (const channel of channels) {
      const reservation = type === NotificationTypes.InactiveAdministrativeCostNotification
        ? `inactivity:${userId}` : undefined;
      await tasks.enqueue(TaskType.SendNotification, serialize({
        ...payload, channel: channel.name, email: recipient ?? user.email,
      }), { reservation, notification: { type, channel: channel.name, recipientId: userId } });
    }
    return true;
  }

  /**
   * A retry must never forward an old reset link to a changed address. Only a notification with an
   * explicit recipient may go to an address that the user does not have.
   */
  async deliver(payload: string): Promise<Completion> {
    const { type, userId, params, channel, email, recipient } = deserialize(payload);
    const user = await User.findOne(UserService.getOptions({ id: userId, allowDeleted: true, allowPos: true }));
    if (!user || (!recipient && user.email !== email)) throw new NotFoundError('Notification recipient unavailable.');
    const target = this.channels.find((candidate) => candidate.name === channel);
    const template = target?.getTemplate(type);
    if (!template) throw new NoNotificationChannelError('Missing notification template.');

    // Channels send to the address of the user they get. The copy keeps the entity itself unchanged.
    const addressee = recipient ? Object.assign(new User(), user, { email }) : user;
    await target.send(addressee, await target.apply(template, params));
    return async (manager) => {
      try {
        await target.log(user, type, manager);
      } catch {
        // A missing log must not cause another delivery of an accepted message.
        getConfiguredLogger('Notifier').error('notifier.channel_log.failed', { userId, type, channel });
      }
      if (type === NotificationTypes.InactiveAdministrativeCostNotification) {
        await manager.update(User, userId, { inactiveNotificationSentAt: new Date() });
      }
    };
  }
}
