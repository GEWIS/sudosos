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
import UserSyncManager from '../../../../src/service/sync/user/user-sync-manager';
import { UserSyncService } from '../../../../src/service/sync/user/user-sync-service';
import User, { UserType } from '../../../../src/entity/user/user';
import { defaultAfter, defaultBefore, DefaultContext } from '../../../helpers/test-helpers';
import { finishWithFakeTimers } from '../../../helpers/fake-timers';
import { ExternalServiceError, RateLimitedError } from '../../../../src/errors';

class TestSyncService extends UserSyncService {
  public targets: UserType[] = [UserType.MEMBER, UserType.ORGAN];

  public shouldSkip = false;

  public shouldFail = false;

  public shouldThrow = false;

  public shouldThrowInPre = false;

  public shouldThrowInSync = false;

  public preCalled = false;

  public postCalled = false;

  public fetchCalled = false;

  public syncCalled = false;

  public downCalled = false;

  public guardCalled = false;

  async guard(user: User): Promise<boolean> {
    this.guardCalled = true;
    return this.targets.includes(user.type) && !this.shouldSkip;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Test double keeps the base method signature.
  public async sync(user: User, isDryRun?: boolean): Promise<boolean> {
    this.syncCalled = true;
    if (this.shouldThrowInSync) {
      throw new Error('Test sync error');
    }
    return !this.shouldFail;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Test double keeps the base method signature.
  async down(user: User, isDryRun?: boolean): Promise<void> {
    this.downCalled = true;
    if (this.shouldThrow) {
      throw new Error('Test down error');
    }
  }

  async fetch(): Promise<void> {
    this.fetchCalled = true;
    if (this.shouldThrow) {
      throw new Error('Test fetch error');
    }
  }

  async pre(): Promise<void> {
    this.preCalled = true;
    if (this.shouldThrowInPre) {
      throw new Error('Test pre error');
    }
  }

  async post(): Promise<void> {
    this.postCalled = true;
    if (this.shouldThrow) {
      throw new Error('Test post error');
    }
  }

  reset(): void {
    this.shouldSkip = false;
    this.shouldFail = false;
    this.shouldThrow = false;
    this.shouldThrowInPre = false;
    this.shouldThrowInSync = false;
    this.preCalled = false;
    this.postCalled = false;
    this.fetchCalled = false;
    this.syncCalled = false;
    this.downCalled = false;
    this.guardCalled = false;
  }
}

describe('UserSyncManager', (): void => {
  let ctx: DefaultContext;
  let syncManager: UserSyncManager;
  let testService1: TestSyncService;
  let testService2: TestSyncService;

  beforeAll(async (): Promise<void> => {
    ctx = await defaultBefore();
  });

  afterAll(async (): Promise<void> => {
    await defaultAfter(ctx);
  });

  beforeEach(async (): Promise<void> => {
    await ctx.connection.query('DELETE FROM user');
    
    testService1 = new TestSyncService();
    testService2 = new TestSyncService();
    syncManager = new UserSyncManager([testService1, testService2]);
  });

  afterEach((): void => {
    testService1.reset();
    testService2.reset();
  });

  describe('getTargets', (): void => {
    it('should return users of types targeted by services', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      const organ = await User.save({
        firstName: 'Organ',
        lastName: 'User',
        type: UserType.ORGAN,
        active: true,
        tosRequired: false,
        canGoIntoDebt: true,
      });

      const localUser = await User.save({
        firstName: 'Local',
        lastName: 'User',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      const targets = await syncManager.getTargets();

      // Should include MEMBER and ORGAN users, but not LOCAL_USER
      expect(targets).to.have.length(2);
      expect(targets.some(u => u.id === member.id)).to.be.true;
      expect(targets.some(u => u.id === organ.id)).to.be.true;
      expect(targets.some(u => u.id === localUser.id)).to.be.false;
    });

    it('should not return deleted users', async (): Promise<void> => {
      await User.save({
        firstName: 'Deleted',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        deleted: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      const targets = await syncManager.getTargets();
      expect(targets).to.have.length(0);
    });

    it('should handle empty service list', async (): Promise<void> => {
      const emptyManager = new UserSyncManager([]);
      const targets = await emptyManager.getTargets();
      expect(targets).to.have.length(0);
    });
  });

  describe('run', (): void => {
    it('should successfully sync users and return results', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      await User.save({
        firstName: 'Organ',
        lastName: 'User',
        type: UserType.ORGAN,
        active: true,
        tosRequired: false,
        canGoIntoDebt: true,
      });

      const results = await syncManager.run();

      expect(results.passed).to.have.length(2);
      expect(results.failed).to.have.length(0);
      expect(results.skipped).to.have.length(0);
      expect(testService1.preCalled).to.be.true;
      expect(testService1.postCalled).to.be.true;
      expect(testService2.preCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;
    });

    it('should handle skipped users', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldSkip = true;
      testService2.shouldSkip = true;

      const results = await syncManager.run();

      expect(results.passed).to.have.length(0);
      expect(results.failed).to.have.length(0);
      expect(results.skipped).to.have.length(1);
      expect(results.skipped[0].id).to.eq(member.id);
    });

    it('should handle failed syncs', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldFail = true;
      testService2.shouldFail = true;

      const results = await syncManager.run();

      expect(results.passed).to.have.length(0);
      expect(results.failed).to.have.length(1);
      expect(results.skipped).to.have.length(0);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService1.downCalled).to.be.true;
      expect(testService2.downCalled).to.be.true;
    });

    it('should fail a user when one service fails and another succeeds, and only call down on the failing service', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldFail = false;
      testService2.shouldFail = true;

      const results = await syncManager.run();

      expect(results.passed).to.have.length(0);
      expect(results.failed).to.have.length(1);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.true;
    });

    it('should pass a user when one service passes and another skips', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldSkip = true;
      testService2.shouldFail = false;

      const results = await syncManager.run();

      expect(results.passed).to.have.length(1);
      expect(results.passed[0].id).to.eq(member.id);
      expect(results.failed).to.have.length(0);
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.false;
    });

    it('should fail a user when one service skips and another fails, calling down only on the failing service', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldSkip = true;
      testService2.shouldFail = true;

      const results = await syncManager.run();

      expect(results.failed).to.have.length(1);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.true;
    });

    it('should handle sync errors gracefully', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldThrowInSync = true;
      testService2.shouldThrowInSync = true;

      const results = await syncManager.run();

      expect(results.passed).to.have.length(0);
      expect(results.failed).to.have.length(1);
      expect(results.skipped).to.have.length(0);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.false;
    });

    it('should fail a user when one service throws and another succeeds', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldThrowInSync = true;
      testService2.shouldFail = false;

      const results = await syncManager.run();

      expect(results.passed).to.have.length(0);
      expect(results.failed).to.have.length(1);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService1.syncCalled).to.be.true;
      expect(testService2.syncCalled).to.be.true;
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.false;
    });

    it('should keep evaluating services after one throws and only call down on explicit failures', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldThrowInSync = true;
      testService2.shouldFail = true;

      const results = await syncManager.run();

      expect(results.failed).to.have.length(1);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService1.syncCalled).to.be.true;
      expect(testService2.syncCalled).to.be.true;
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.true;
    });

    it('should continue calling down on other failed services when one down throws', async (): Promise<void> => {
      const member = await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldFail = true;
      testService2.shouldFail = true;
      sinon.stub(testService1, 'down').rejects(new Error('Test down error'));

      const results = await syncManager.run();

      expect(results.failed).to.have.length(1);
      expect(results.failed[0].id).to.eq(member.id);
      expect(testService2.downCalled).to.be.true;

      sinon.restore();
    });

    it('should abort on pre() error and still clean up services', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldThrowInPre = true;

      await expect(syncManager.run()).to.be.rejectedWith('Test pre error');

      expect(testService1.syncCalled).to.be.false;
      expect(testService1.postCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;
    });

    it('should clean up services whose pre() succeeded when a later pre() fails', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService2.shouldThrowInPre = true;

      await expect(syncManager.run()).to.be.rejectedWith('Test pre error');

      expect(testService1.preCalled).to.be.true;
      expect(testService1.postCalled).to.be.true;
      expect(testService1.syncCalled).to.be.false;
    });

    it('should call post() even after errors', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      const syncStub = sinon.stub(testService1, 'sync').callsFake(async (): Promise<boolean> => {
        testService1.syncCalled = true;
        throw new Error('Test sync error');
      });

      await syncManager.run();

      expect(testService1.postCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;

      syncStub.restore();
    });

    it('should propagate getTargets() errors', async (): Promise<void> => {
      const stub = sinon.stub(syncManager, 'getTargets').rejects(new Error('Test getTargets error'));

      try {
        await expect(syncManager.run()).to.be.rejectedWith('Test getTargets error');

        expect(testService1.preCalled).to.be.false;
        expect(testService1.postCalled).to.be.false;
      } finally {
        stub.restore();
      }
    });

    it('should not reject when post() throws', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });
      const postStub = sinon.stub(testService1, 'post').rejects(new Error('Test post error'));

      const results = await syncManager.run();

      expect(results.passed).to.have.length(1);
      postStub.restore();
    });
  });

  describe('runDry', (): void => {
    it('should perform dry run and return results', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      const results = await syncManager.runDry();

      expect(results.passed).to.have.length(1);
      expect(results.failed).to.have.length(0);
      expect(results.skipped).to.have.length(0);
      expect(testService1.syncCalled).to.be.true;
      // Should not call down for passed users
      expect(testService1.downCalled).to.be.false;
    });

    it('should call down() only for the explicit failures in dry run', async (): Promise<void> => {
      await User.save({
        firstName: 'Member',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      });

      testService1.shouldFail = true;
      testService2.shouldFail = false;

      const results = await syncManager.runDry();

      expect(results.passed).to.have.length(0);
      expect(results.failed).to.have.length(1);
      expect(results.skipped).to.have.length(0);
      expect(testService1.downCalled).to.be.true;
      expect(testService2.downCalled).to.be.false;
    });
  });

  describe('rate limits', (): void => {
    const MAX_RETRIES = 3;
    let clock: sinon.SinonFakeTimers;
    let members: User[];
    let warn: sinon.SinonStub;

    const limited = (retryAfterMs?: number) => new RateLimitedError('Too many requests', retryAfterMs);
    const ids = (users: User[]) => users.map((user) => user.id);

    beforeEach(async (): Promise<void> => {
      await User.save([1, 2, 3].map((i) => ({
        firstName: `Member ${i}`,
        type: UserType.MEMBER,
        active: true,
      })));
      members = await syncManager.getTargets();
      // eslint-disable-next-line @typescript-eslint/dot-notation -- `logger` is protected
      warn = sinon.stub(syncManager['logger'], 'warn');
      clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    });

    afterEach((): void => {
      clock.restore();
      sinon.restore();
    });

    it('should wait as long as asked and try the same user again', async (): Promise<void> => {
      const sync = sinon.stub(testService1, 'sync').resolves(true);
      sync.onSecondCall().rejects(limited(30_000));

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(clock.now).to.equal(30_000);
      expect(ids(sync.args.map(([user]) => user))).to.deep.equal(
        [members[0].id, members[1].id, members[1].id, members[2].id],
      );
      expect(results.passed).to.have.length(3);
      expect(warn).to.not.have.been.called;
    });

    it('should stop only the limited service after the last retry', async (): Promise<void> => {
      const sync = sinon.stub(testService1, 'sync').rejects(limited(1_000));
      const otherSync = sinon.spy(testService2, 'sync');

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(clock.now).to.equal(MAX_RETRIES * 1_000);
      expect(sync.callCount).to.equal(1 + MAX_RETRIES);
      expect(ids(otherSync.args.map(([user]) => user))).to.deep.equal(ids(members));
      expect(ids(results.passed)).to.deep.equal(ids(members));
      expect(testService1.downCalled).to.be.false;
      expect(testService1.postCalled).to.be.true;
      expect(warn.withArgs('sync.rate_limited')).to.have.been.calledOnce;
    });

    it('should skip the users that no service could check', async (): Promise<void> => {
      testService2.shouldSkip = true;
      const sync = sinon.stub(testService1, 'sync').resolves(true);
      sync.onSecondCall().rejects(limited());

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(sync.callCount).to.equal(2);
      expect(ids(results.passed)).to.deep.equal([members[0].id]);
      expect(results.failed).to.be.empty;
      expect(ids(results.skipped)).to.deep.equal([members[1].id, members[2].id]);
      expect(testService1.downCalled).to.be.false;
    });

    it('should still call down on another service that fails', async (): Promise<void> => {
      sinon.stub(testService1, 'sync').rejects(limited());
      testService2.shouldFail = true;

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(ids(results.failed)).to.deep.equal(ids(members));
      expect(testService1.downCalled).to.be.false;
      expect(testService2.downCalled).to.be.true;
    });

    it('should wait at most 10 minutes in one run', async (): Promise<void> => {
      const many = Array.from({ length: 12 }, (_, i) => User.create({ id: 1000 + i, type: UserType.MEMBER }));
      sinon.stub(syncManager, 'getTargets').resolves(many);
      testService2.shouldSkip = true;
      const seen = new Set<number>();
      sinon.stub(testService1, 'sync').callsFake(async (user) => {
        if (seen.has(user.id)) return true;
        seen.add(user.id);
        throw limited(60_000);
      });

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(clock.now).to.equal(10 * 60_000);
      expect(results.passed).to.have.length(10);
      expect(results.skipped).to.have.length(2);
      expect(warn.withArgs('sync.rate_limited')).to.have.been.calledOnce;
    });

    it('should call a stopped service again in the next run', async (): Promise<void> => {
      const sync = sinon.stub(testService1, 'sync').resolves(true);
      sync.onFirstCall().rejects(limited());

      await finishWithFakeTimers(clock, syncManager.run());
      expect(sync.callCount).to.equal(1);
      await finishWithFakeTimers(clock, syncManager.run());
      expect(sync.callCount).to.equal(1 + members.length);
    });

    it('should still check everyone when the user to start with is gone', async (): Promise<void> => {
      const sync = sinon.stub(testService1, 'sync').resolves(true);

      await finishWithFakeTimers(clock, syncManager.run(false, undefined, -1));

      expect(ids(sync.args.map(([user]) => user))).to.deep.equal(ids(members));
    });

    it('should count only users that the limited service would have checked', async (): Promise<void> => {
      await User.save({ firstName: 'Organ', type: UserType.ORGAN, active: true });
      testService1.targets = [UserType.MEMBER];
      sinon.stub(testService1, 'sync').rejects(limited());

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(results.passed).to.have.length(4);
      expect(ids(results.unchecked)).to.deep.equal(ids(members));
      expect(warn).to.have.been.calledWith('sync.incomplete', { unchecked: 3, total: 4 });
    });

    it('should stay stopped when a fetch runs at the same time', async (): Promise<void> => {
      const sync = sinon.stub(testService1, 'sync').rejects(limited());
      sinon.stub(testService2, 'sync').callsFake(async () => {
        await syncManager.fetch();
        return true;
      });

      await finishWithFakeTimers(clock, syncManager.run());

      expect(sync.callCount).to.equal(1);
    });

    it('should not wait for other errors of an external service', async (): Promise<void> => {
      const sync = sinon.stub(testService1, 'sync').rejects(new ExternalServiceError('Unavailable'));

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(clock.now).to.equal(0);
      expect(sync.callCount).to.equal(members.length);
      expect(results.failed).to.have.length(members.length);
      expect(testService1.downCalled).to.be.false;
    });

    it('should wait and try pre() again', async (): Promise<void> => {
      const pre = sinon.stub(testService1, 'pre').resolves();
      pre.onFirstCall().rejects(limited(2_000));

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(clock.now).to.equal(2_000);
      expect(pre.callCount).to.equal(2);
      expect(testService1.syncCalled).to.be.true;
      expect(results.passed).to.have.length(3);
    });

    it('should run the other services when pre() stays limited', async (): Promise<void> => {
      sinon.stub(testService1, 'pre').rejects(limited());

      const results = await finishWithFakeTimers(clock, syncManager.run());

      expect(testService1.syncCalled).to.be.false;
      expect(testService1.downCalled).to.be.false;
      expect(testService2.syncCalled).to.be.true;
      expect(results.passed).to.have.length(3);
      expect(ids(results.unchecked)).to.deep.equal(ids(members));
      expect(warn.withArgs('sync.rate_limited')).to.have.been.calledOnce;
    });

    it('should reject when pre() stays limited for every service', async (): Promise<void> => {
      sinon.stub(testService1, 'pre').rejects(limited());
      sinon.stub(testService2, 'pre').rejects(limited());

      await expect(finishWithFakeTimers(clock, syncManager.run())).to.be.rejectedWith(RateLimitedError);

      expect(testService1.syncCalled).to.be.false;
      expect(testService1.postCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;
    });
  });

  describe('fetch', (): void => {
    it('should call fetch on all services', async (): Promise<void> => {
      await syncManager.fetch();

      expect(testService1.preCalled).to.be.true;
      expect(testService1.fetchCalled).to.be.true;
      expect(testService1.postCalled).to.be.true;
      expect(testService2.preCalled).to.be.true;
      expect(testService2.fetchCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;
    });

    it('should handle fetch errors gracefully', async (): Promise<void> => {
      const originalFetch = testService1.fetch;
      testService1.fetch = async (): Promise<void> => {
        testService1.fetchCalled = true;
        throw new Error('Test fetch error');
      };

      await expect(syncManager.fetch()).to.not.be.rejected;
      expect(testService1.postCalled).to.be.true;

      testService1.fetch = originalFetch;
    });

    it('should call post() even after fetch errors', async (): Promise<void> => {
      const originalFetch = testService1.fetch;
      testService1.fetch = async (): Promise<void> => {
        testService1.fetchCalled = true;
        throw new Error('Test fetch error');
      };

      await syncManager.fetch();

      expect(testService1.postCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;

      testService1.fetch = originalFetch;
    });

    it('should continue with the next service when post() throws', async (): Promise<void> => {
      const postStub = sinon.stub(testService1, 'post').rejects(new Error('Test post error'));

      await expect(syncManager.fetch()).to.not.be.rejected;
      expect(testService2.fetchCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;

      postStub.restore();
    });
  });

  describe('pre and post', (): void => {
    it('should call pre on all services', async (): Promise<void> => {
      await syncManager.pre();

      expect(testService1.preCalled).to.be.true;
      expect(testService2.preCalled).to.be.true;
    });

    it('should call post on all services', async (): Promise<void> => {
      await syncManager.post();

      expect(testService1.postCalled).to.be.true;
      expect(testService2.postCalled).to.be.true;
    });
  });
});
