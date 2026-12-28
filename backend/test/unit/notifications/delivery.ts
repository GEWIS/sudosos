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
import { defaultContext, DefaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { UserFactory } from '../../helpers/user-factory';
import dinero from 'dinero.js';
import Notifier, { UserWillGetFinedOptions } from '../../../src/notifications';
import { NotificationTypes } from '../../../src/notifications/notification-types';
import Task, { TaskStatus } from '../../../src/entity/task';
import User from '../../../src/entity/user/user';
import NotificationLog from '../../../src/entity/notifications/notification-log';
import { NotificationChannels } from '../../../src/entity/notifications/user-notification-preference';
import UserService from '../../../src/service/user-service';
import UserDataExportService from '../../../src/service/user-data-export-service';
import TaskRunner from '../../../src/workers/task-runner';
import { sendMail } from '../../root-hooks';

describe('Notification delivery', () => {
  let ctx: DefaultContext;

  beforeAll(async () => {
    ctx = await defaultContext();
    await truncateAllTables(ctx.connection);
  });

  beforeEach(async () => {
    await Task.clear();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  it('accepts a notification without calling SMTP, even without Redis', async () => {
    const user = await (await UserFactory()).get();
    const accepted = await Notifier.getInstance().notify({
      userId: user.id, type: NotificationTypes.ChangedPin, params: {},
    });
    expect(accepted).to.equal(true);
    expect(sendMail).not.to.have.been.called;
  });

  async function queueMessage() {
    const user = await (await UserFactory()).get();
    await Notifier.getInstance().notify({ userId: user.id, type: NotificationTypes.ChangedPin, params: {} });
    return user;
  }

  it('renders the original fine amount, balance and reference date in the worker', async () => {
    const user = await (await UserFactory()).get();
    const params = new UserWillGetFinedOptions(new Date('2024-01-05'), dinero({ amount: 250 }), dinero({ amount: -1010 }));
    await Notifier.getInstance().notify({ userId: user.id, type: NotificationTypes.UserWillGetFined, params });
    expect(sendMail).not.to.have.been.called;
    await new TaskRunner().runOne();
    expect(sendMail).to.have.been.calledOnce;
    const message = sendMail.firstCall.args[0];
    expect(message.text).to.include('2024').and.include(params.fine.toFormat()).and.include(params.balance.toFormat());
  });

  it('only logs delivery after a successful retry and keeps SMTP details private', async () => {
    const user = await queueMessage();
    sendMail.onFirstCall().rejects(new Error('private SMTP details'));
    const runner = new TaskRunner();
    await runner.runOne();
    const [task] = await Task.find();
    expect(task).to.include({ status: TaskStatus.Pending, lastError: 'DELIVERY_FAILED' });
    expect(await NotificationLog.countBy({ user: { id: user.id } })).to.equal(0);
    await Task.update(task.id, { availableAt: new Date(0) });
    await runner.runOne();
    expect(sendMail).to.have.been.calledTwice;
    expect(await Task.findOneByOrFail({ id: task.id })).to.include({ status: TaskStatus.Completed, attempts: 2 });
    expect(await NotificationLog.countBy({ user: { id: user.id } })).to.equal(1);
  });

  it('keeps the type, channel and recipient after delivery', async () => {
    const user = await queueMessage();
    const details = {
      notificationType: NotificationTypes.ChangedPin,
      notificationChannel: NotificationChannels.EMAIL,
      recipientId: user.id,
    };
    expect((await Task.find())[0]).to.include({ status: TaskStatus.Pending, ...details });
    await new TaskRunner().runOne();
    expect((await Task.find())[0]).to.include({ status: TaskStatus.Completed, ...details });
  });

  it('keeps the details after a failed attempt', async () => {
    const user = await queueMessage();
    sendMail.onFirstCall().rejects(new Error('refused'));
    await new TaskRunner().runOne();
    expect((await Task.find())[0]).to.include({
      lastError: 'DELIVERY_FAILED', notificationType: NotificationTypes.ChangedPin, recipientId: user.id,
    });
  });

  it('exports a notification that was not sent, and then only the sent one', async () => {
    const user = await queueMessage();
    await queueMessage();
    const subject = await User.findOneOrFail(UserService.getOptions({ id: user.id }));
    const read = () => new UserDataExportService().getUserDataExport(subject, []);

    const waiting = await read();
    expect(waiting.notifications).to.deep.equal([]);
    expect(waiting.unsentNotifications).to.have.length(1);
    expect(waiting.unsentNotifications[0]).to.include({
      type: NotificationTypes.ChangedPin, handler: NotificationChannels.EMAIL, status: TaskStatus.Pending,
    });

    await Task.update({ recipientId: user.id }, { status: TaskStatus.Failed });
    expect((await read()).unsentNotifications[0].status).to.equal(TaskStatus.Failed);

    await Task.update({ recipientId: user.id }, { status: TaskStatus.Pending });
    await new TaskRunner().runOne();
    const sent = await read();
    expect(sent.notifications).to.have.length(1);
    expect(sent.unsentNotifications).to.deep.equal([]);
  });

  it('does not send a queued message to a replacement address', async () => {
    const user = await queueMessage();
    await User.update(user.id, { email: 'replacement@example.invalid' });
    await new TaskRunner().runOne();
    expect(sendMail).not.to.have.been.called;
    expect((await Task.find())[0].lastError).to.equal('DELIVERY_FAILED');
  });

  it('drains active handlers on shutdown without taking more work', async () => {
    await queueMessage();
    await queueMessage();
    await queueMessage();
    let release: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    sendMail.returns(gate);
    const runner = new TaskRunner();
    runner.start(2);
    try {
      await vi.waitFor(() => expect(sendMail).to.have.been.calledTwice);
    } finally {
      const closing = runner.close();
      release();
      await closing;
    }
    expect(await Task.countBy({ status: TaskStatus.Completed })).to.equal(2);
    expect(await Task.countBy({ status: TaskStatus.Pending })).to.equal(1);
  });
});
