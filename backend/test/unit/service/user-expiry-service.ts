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

import { DataSource } from 'typeorm';
import { expect } from 'chai';
import sinon, { SinonSandbox, SinonSpy } from 'sinon';
import Database from '../../../src/database/database';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import PayoutRequestService from '../../../src/service/payout-request-service';
import User, { LocalUserTypes, UserType } from '../../../src/entity/user/user';
import UserExpiryService from '../../../src/service/user-expiry-service';
import Notifier from '../../../src/notifications';
import { rootStubs } from '../../root-hooks';
import Mailer from '../../../src/mailer';
import AuditService from '../../../src/service/audit-service';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';

describe('UserExpiryService', () => {
  let ctx: {
    connection: DataSource;
  };

  let sandbox: SinonSandbox;
  let notifyFake: SinonSpy;

  async function createUser(overrides: Partial<User> & { type: UserType }): Promise<User> {
    return User.save({
      firstName: 'Test',
      lastName: 'User',
      active: true,
      deleted: false,
      expiryNotificationSent: false,
      email: 'test@example.com',
      ...overrides,
    } as User);
  }

  async function requestPayout(user: User): Promise<PayoutRequest> {
    await generateBalance(500, user.id);
    return new PayoutRequestService().createPayoutRequest({
      forId: user.id, bankAccountName: 'Test User', bankAccountNumber: 'NL22ABNA0528195913',
    }, user);
  }

  function daysFromNow(days: number): Date {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d;
  }

  beforeEach(async () => {
    const connection = await Database.initialize();
    ctx = { connection };

    rootStubs?.mail.restore();
    Mailer.reset();

    sandbox = sinon.createSandbox();
    notifyFake = sandbox.spy();
    sandbox.stub(Notifier, 'getInstance').returns({ notify: notifyFake } as any);
  });

  afterEach(async () => {
    sandbox.restore();
    await finishTestDB(ctx.connection);
  });

  describe('deactivateExpiredUsers', () => {
    it('should deactivate active local users whose expiryDate is in the past', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result.map((u) => u.id)).to.include(user.id);
      const updated = await User.findOne({ where: { id: user.id } });
      expect(updated.active).to.be.false;
    });

    it('should deactivate all LocalUserTypes, not just LOCAL_USER', async () => {
      const users = await Promise.all(
        LocalUserTypes.map((type) => createUser({ type, expiryDate: daysFromNow(-1) })),
      );

      const result = await new UserExpiryService().deactivateExpiredUsers();
      const resultIds = result.map((u) => u.id);

      for (const user of users) {
        expect(resultIds).to.include(user.id);
      }
    });

    it('should not deactivate users without an expiryDate', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: null });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      const updated = await User.findOne({ where: { id: user.id } });
      expect(updated.active).to.be.true;
    });

    it('should not deactivate users whose expiryDate is in the future', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(10) });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      const updated = await User.findOne({ where: { id: user.id } });
      expect(updated.active).to.be.true;
    });

    it('should not deactivate already-inactive users', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, active: false, expiryDate: daysFromNow(-1) });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
    });

    it('should not deactivate deleted users', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, deleted: true, expiryDate: daysFromNow(-1) });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
    });

    it('should not deactivate non-local users', async () => {
      const user = await createUser({ type: UserType.MEMBER, expiryDate: daysFromNow(-1) });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      const updated = await User.findOne({ where: { id: user.id } });
      expect(updated.active).to.be.true;
    });

    it('should send an account-expired notification for each deactivated user', async () => {
      await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) });
      await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-2) });

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(notifyFake.callCount).to.equal(result.length);
    });

    it('should not send notifications when no users are deactivated', async () => {
      await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(10) });

      await new UserExpiryService().deactivateExpiredUsers();

      expect(notifyFake.callCount).to.equal(0);
    });

    it('should record a USER_UPDATE audit entry when deactivating a user', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) });

      await new UserExpiryService().deactivateExpiredUsers();

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.USER_UPDATE, entityType: AuditEntityType.USER, entityId: String(user.id) },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.USER_EXPIRY);
      expect(entry.changes).to.deep.equal({ active: { before: true, after: false } });
    });

    it('should roll back deactivation and skip the notification when writing the audit entry fails', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) });
      sandbox.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result).to.be.empty;
      const stored = await User.findOne({ where: { id: user.id } });
      expect(stored.active).to.be.true;
      expect(notifyFake.callCount).to.equal(0);
    });

    it('should skip a user whose account is extended while the others are handled', async () => {
      const users = await Promise.all([1, 2].map(() => createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) })));
      const expiryDate = daysFromNow(100);
      sandbox.restore();
      const notify = sandbox.stub().callsFake(async ({ userId }: { userId: number }) => {
        await User.update(users.find((u) => u.id !== userId).id, { expiryDate });
      });
      sandbox.stub(Notifier, 'getInstance').returns({ notify } as any);

      const result = await new UserExpiryService().deactivateExpiredUsers();

      expect(result).to.have.lengthOf(1);
      const extended = await User.findOneByOrFail({ id: users.find((u) => u.id !== result[0].id).id });
      expect(extended.active).to.be.true;
      expect(extended.expiryDate.getTime()).to.be.greaterThan(Date.now());
    });

    it('should deactivate and notify an expired user once their payout request is cancelled', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) });
      const { id } = await requestPayout(user);

      expect(await new UserExpiryService().deactivateExpiredUsers()).to.be.empty;
      expect(notifyFake.callCount).to.equal(0);

      await new PayoutRequestService().updateStatus(id, PayoutRequestState.CANCELLED, user);
      expect((await User.findOneByOrFail({ id: user.id })).active).to.be.true;
      expect((await new UserExpiryService().deactivateExpiredUsers()).map((u) => u.id)).to.deep.equal([user.id]);
      expect(notifyFake.callCount).to.equal(1);
    });
  });

  describe('notifyNearExpirationUsers', () => {
    it('should notify active local users expiring within 30 days', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15) });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.include(user.id);
      expect(notifyFake.callCount).to.equal(1);
    });

    it('should notify all LocalUserTypes, not just LOCAL_USER', async () => {
      const users = await Promise.all(
        LocalUserTypes.map((type) => createUser({ type, expiryDate: daysFromNow(15) })),
      );

      const result = await new UserExpiryService().notifyNearExpirationUsers();
      const resultIds = result.map((u) => u.id);

      for (const user of users) {
        expect(resultIds).to.include(user.id);
      }
    });

    it('should not notify users expiring more than 30 days from now', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(31) });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      expect(notifyFake.callCount).to.equal(0);
    });

    it('should not notify users that have already expired', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(-1) });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      expect(notifyFake.callCount).to.equal(0);
    });

    it('should not notify users without an expiryDate', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: null });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      expect(notifyFake.callCount).to.equal(0);
    });

    it('should not notify inactive users', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, active: false, expiryDate: daysFromNow(15) });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
    });

    it('should not notify deleted users', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, deleted: true, expiryDate: daysFromNow(15) });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
    });

    it('should not notify non-local users', async () => {
      const user = await createUser({ type: UserType.MEMBER, expiryDate: daysFromNow(15) });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.not.include(user.id);
      expect(notifyFake.callCount).to.equal(0);
    });

    it('should set expiryNotificationSent to true after notifying', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15) });

      await new UserExpiryService().notifyNearExpirationUsers();

      const updated = await User.findOne({ where: { id: user.id } });
      expect(updated.expiryNotificationSent).to.be.true;
    });

    it('should not notify users that have already been notified', async () => {
      await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15), expiryNotificationSent: true });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result).to.be.empty;
      expect(notifyFake.callCount).to.equal(0);
    });

    /**
     * Notify two users, and change the second one while the first one is emailed.
     * @returns the second user as stored afterwards, and the expiry date in the email to them, if any
     */
    async function changeDuringNotify(change: (user: User) => Promise<unknown>) {
      const users = await Promise.all([1, 2].map(() => createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15) })));
      sandbox.restore();
      let second: User;
      const notify = sandbox.stub();
      notify.onFirstCall().callsFake(async ({ userId }: { userId: number }) => {
        second = users.find((u) => u.id !== userId);
        await change(second);
      });
      sandbox.stub(Notifier, 'getInstance').returns({ notify } as any);

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result).to.have.lengthOf(notify.callCount);
      const emailed: Date | undefined = notify.args.map(([options]) => options)
        .find(({ userId }) => userId === second.id)?.params.expiryDate;
      return { stored: await User.findOneByOrFail({ id: second.id }), emailed };
    }

    it('should skip a user who becomes inactive while another is emailed', async () => {
      const { stored, emailed } = await changeDuringNotify(requestPayout);
      expect(emailed).to.be.undefined;
      expect(stored).to.deep.include({ active: false, expiryNotificationSent: false });
    });

    it('should skip a user whose account is extended while another is emailed', async () => {
      const { stored, emailed } = await changeDuringNotify(({ id }) => User.update(id, { expiryDate: daysFromNow(100) }));
      expect(emailed).to.be.undefined;
      expect(stored.expiryNotificationSent).to.be.false;
      expect(stored.expiryDate.getTime()).to.be.greaterThan(daysFromNow(99).getTime());
    });

    it('should email the stored expiry date when it changes while another is emailed', async () => {
      const { stored, emailed } = await changeDuringNotify(({ id }) => User.update(id, { expiryDate: daysFromNow(20) }));
      expect(emailed).to.deep.equal(stored.expiryDate);
      expect(emailed.getTime()).to.be.greaterThan(daysFromNow(19).getTime());
      expect(stored.expiryNotificationSent).to.be.true;
    });

    it('should only notify users not yet notified when a mix exists', async () => {
      const notYetNotified = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15), expiryNotificationSent: false });
      await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15), expiryNotificationSent: true });

      const result = await new UserExpiryService().notifyNearExpirationUsers();

      expect(result.map((u) => u.id)).to.deep.equal([notYetNotified.id]);
      expect(notifyFake.callCount).to.equal(1);
    });

    it('should record a USER_UPDATE audit entry when marking a user notified', async () => {
      const user = await createUser({ type: UserType.LOCAL_USER, expiryDate: daysFromNow(15) });

      await new UserExpiryService().notifyNearExpirationUsers();

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.USER_UPDATE, entityType: AuditEntityType.USER, entityId: String(user.id) },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.USER_EXPIRY);
      expect(entry.changes).to.deep.equal({ expiryNotificationSent: { before: false, after: true } });
    });
  });
});
