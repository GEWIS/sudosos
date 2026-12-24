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

import sinon, { SinonSandbox } from 'sinon';
import generateBalance, { defaultBefore, DefaultContext, finishTestDB } from '../../helpers/test-helpers';
import Mailer from '../../../src/mailer';
import { BasicApi, MemberAllAttributes, MembersApi } from 'gewisdb-ts-client';
import GewisDBSyncService from '../../../src/gewis/service/gewisdb-sync-service';
import { expect } from 'chai';
import { rootStubs } from '../../root-hooks';
import MemberUser from '../../../src/entity/user/member-user';
import User from '../../../src/entity/user/user';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import AuthenticationService from '../../../src/service/authentication-service';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import UserService from '../../../src/service/user-service';
import Redis from 'ioredis';
import PayoutRequestService from '../../../src/service/payout-request-service';
import { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';

async function createMemberUser(user: User, memberId: number): Promise<MemberUser> {
  expect(await MemberUser.findOne({ where: { user: { id: user.id } } })).to.be.null;
  expect(await MemberUser.findOne({ where: { memberId } })).to.be.null;
  const memberUser = Object.assign(new MemberUser(), {
    user,
    memberId,
  });
  await memberUser.save();
  return memberUser;
}

function toWebResponse(memberUser: MemberUser): MemberAllAttributes {
  // Expiration is one year in the future.
  const d = new Date(memberUser.user.updatedAt);
  const year = d.getFullYear();
  const month = d.getMonth();
  const day = d.getDate();
  const expiration = new Date(year + 1, month, day);

  return {
    deleted: memberUser.user.deleted,
    email:  memberUser.user.email,
    expiration: expiration.toISOString(),
    given_name: memberUser.user.firstName,
    family_name: memberUser.user.lastName,
    is_18_plus: memberUser.user.ofAge,
    lidnr: memberUser.memberId,
  };
}

async function checkUpdateAgainstDB(update: MemberAllAttributes, userId: number) {
  const dbUser = await MemberUser.findOne({ where: { userId }, relations: {
    user: true,
  } });
  expect(dbUser).to.not.be.undefined;
  expect(dbUser.user.deleted).to.eq(update.deleted);
  expect(dbUser.user.email).to.eq(update.email);
  expect(dbUser.user.firstName).to.eq(update.given_name);
  expect(dbUser.user.lastName).to.eq(update.family_name);
  expect(dbUser.user.ofAge).to.eq(update.is_18_plus);
  expect(dbUser.memberId).to.eq(update.lidnr);
}

describe('GewisDBSyncService', () => {
  let ctx: DefaultContext & {
    mailer: Mailer,
  };
  let membersApiStub: sinon.SinonStubbedInstance<MembersApi>;
  let basicApiStub: sinon.SinonStubbedInstance<BasicApi>;
  let sandbox: SinonSandbox;
  let serverSettingsStore: ServerSettingsStore;
  let redis: Redis;

  beforeAll(async () => {

    redis = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      maxRetriesPerRequest: null,
    });

    const mailer = new Mailer(redis);

    ctx = {
      ...(await defaultBefore()),
      mailer,
    } as any;
    ServerSettingsStore.deleteInstance();
    serverSettingsStore = await ServerSettingsStore.getInstance().initialize();
  });

  beforeEach(async () => {
    rootStubs?.mail.restore();
    await serverSettingsStore.setSetting('allowGewisSyncDelete', false);
    try {
      Mailer.getInstance();
    } catch (e) {
      new Mailer(redis);
    }
    sandbox = sinon.createSandbox();
  });

  afterAll(async () => {
    Mailer.reset();
    if (redis) await redis.quit();
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    sandbox.restore();
    sinon.restore();
  });
  
  describe('sync', () => {
    let syncService: GewisDBSyncService;

    beforeEach(() => {
      syncService = new GewisDBSyncService();
      membersApiStub = sinon.createStubInstance(MembersApi);
      basicApiStub = sinon.createStubInstance(BasicApi);
      // @ts-expect-error - `api` is private
      syncService.api = membersApiStub as any;
      // @ts-expect-error - `pinger` is private
      syncService.pinger = basicApiStub as any;

      basicApiStub.healthGet.resolves({ data: { healthy: true, sync_paused: false } } as any);
    });

    describe('guard', () => {
      it('should return true if user is a GEWIS user', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            const result = await syncService.guard(memberUser.user);
            expect(result).to.be.true;
          },
        );
      });

      it('should return false if user is not a GEWIS user', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const result = await syncService.guard(user);
            expect(result).to.be.false;
          },
        );
      });
    });


    it('should abort synchronization if GEWISDB API is unhealthy', async () => {
      basicApiStub.healthGet.resolves({ data: { healthy: false, sync_paused: false } } as any);
      await expect(syncService.pre()).to.be.rejectedWith('GEWISDB is not ready for syncing');
      sinon.assert.calledOnce(basicApiStub.healthGet);
    });

    it('should allow syncing if GEWISDB API is healthy', async () => {
      basicApiStub.healthGet.resolves({ data: { healthy: true, sync_paused: false } } as any);
      const result = await syncService.pre();
      expect(result).to.be.undefined;
      sinon.assert.calledOnce(basicApiStub.healthGet);
    });

    it('should thrown an error if GEWIS User is not found', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          await expect(syncService.sync(user)).to.be.rejectedWith('Member User not found.');
        },
      );
    });

    it('should update user details if sync is needed', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          const updatedResponse: MemberAllAttributes = toWebResponse(memberUser);
          updatedResponse.given_name = 'UpdatedName';
          updatedResponse.family_name = 'UpdatedFamily';
          updatedResponse.email = 'updated@example.com';
          updatedResponse.is_18_plus = true;

          membersApiStub.membersLidnrGet.resolves({ data: { data: updatedResponse } } as any);

          const result = await syncService.sync(memberUser.user);
          expect(result).to.be.true;
          await checkUpdateAgainstDB(updatedResponse, memberUser.user.id);
        },
      );
    });

    it('should record a USER_UPDATE audit entry when user details change', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          const ofAgeBefore = memberUser.user.ofAge;
          const updatedResponse: MemberAllAttributes = toWebResponse(memberUser);
          updatedResponse.given_name = 'AuditName';
          updatedResponse.family_name = 'AuditFamily';
          updatedResponse.email = 'audit@example.com';
          updatedResponse.is_18_plus = true;
          membersApiStub.membersLidnrGet.resolves({ data: { data: updatedResponse } } as any);

          await syncService.sync(memberUser.user);

          const entry = await AuditLogEntry.findOne({
            where: {
              action: AuditAction.USER_UPDATE,
              entityType: AuditEntityType.USER,
              entityId: String(user.id),
            },
          });
          expect(entry).to.not.be.null;
          expect(entry.systemActor).to.equal(SystemActor.GEWISDB_SYNC);
          expect(entry.changes.firstName).to.deep.equal({ changed: true });
          expect(entry.changes.lastName).to.deep.equal({ changed: true });
          expect(entry.changes.email).to.deep.equal({ changed: true });
          expect(entry.changes.ofAge).to.deep.equal({ before: ofAgeBefore, after: true });
        },
      );
    });

    it('should not record a USER_UPDATE audit entry when nothing changes', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          const updatedResponse: MemberAllAttributes = toWebResponse(memberUser);
          membersApiStub.membersLidnrGet.resolves({ data: { data: updatedResponse } } as any);

          expect(await syncService.sync(memberUser.user)).to.be.true;
          expect(await AuditLogEntry.count({
            where: { action: AuditAction.USER_UPDATE, entityId: String(user.id) },
          })).to.equal(0);
        },
      );
    });

    it('should not update user details in dry-run mode', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          const originalFirstName = memberUser.user.firstName;
          const originalLastName = memberUser.user.lastName;
          const originalEmail = memberUser.user.email;
          const originalOfAge = memberUser.user.ofAge;

          const updatedResponse: MemberAllAttributes = toWebResponse(memberUser);
          updatedResponse.given_name = 'UpdatedName';
          updatedResponse.family_name = 'UpdatedFamily';
          updatedResponse.email = 'updated@example.com';
          updatedResponse.is_18_plus = true;

          membersApiStub.membersLidnrGet.resolves({ data: { data: updatedResponse } } as any);

          const result = await syncService.sync(memberUser.user, true);
          expect(result).to.be.true;

          const dbUser = await MemberUser.findOne({ where: { userId: memberUser.user.id }, relations: {
            user: true,
          } });
          expect(dbUser.user.firstName).to.eq(originalFirstName);
          expect(dbUser.user.lastName).to.eq(originalLastName);
          expect(dbUser.user.email).to.eq(originalEmail);
          expect(dbUser.user.ofAge).to.eq(originalOfAge);

          // The in-memory entity returned to the preview must also keep its stored values
          expect(memberUser.user.firstName).to.eq(originalFirstName);
          expect(memberUser.user.lastName).to.eq(originalLastName);
          expect(memberUser.user.email).to.eq(originalEmail);
          expect(memberUser.user.ofAge).to.eq(originalOfAge);
          expect(await AuditLogEntry.count({
            where: { action: AuditAction.USER_UPDATE, entityId: String(memberUser.user.id) },
          })).to.equal(0);
        },
      );
    });

    it('should return false if user has no GEWISDB entry', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          membersApiStub.membersLidnrGet.resolves({ data: { data: null } } as any);

          const result = await syncService.sync(memberUser.user);
          expect(result).to.be.false;
        },
      );
    });
    
    it('should return false if user is expired', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          const updatedResponse: MemberAllAttributes = toWebResponse(memberUser);
          updatedResponse.expiration = new Date(Date.now() - 100000).toISOString();
          membersApiStub.membersLidnrGet.resolves({ data: { data: updatedResponse } } as any);

          const result = await syncService.sync(memberUser.user);
          expect(result).to.be.false;
        },
      );
    });
      
    it('should return true if no update is needed', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (user: User) => {
          const memberUser = await createMemberUser(user, user.id);
          const updatedResponse: MemberAllAttributes = toWebResponse(memberUser);
          membersApiStub.membersLidnrGet.resolves({ data: { data: updatedResponse } } as any);
          const result = await syncService.sync(memberUser.user);
          expect(result).to.be.true;
        });
    }); 

    describe('with a waiting payout request', () => {
      const requestPayout = (user: User) => new PayoutRequestService().createPayoutRequest({
        forId: user.id, bankAccountName: 'Payout Sync', bankAccountNumber: 'NL22ABNA0528195913',
      }, user);
      const respondWith = (update: MemberAllAttributes) => membersApiStub.membersLidnrGet
        .resolves({ data: { data: update } } as any);
      const syncEntries = (id: number) => AuditLogEntry.countBy({
        entityType: AuditEntityType.USER, entityId: String(id), systemActor: SystemActor.GEWISDB_SYNC,
      });

      it('should write nothing when only `active` differs, and update the other fields', async () => {
        const user = await (await (await UserFactory()).addBalance(500)).get();
        const memberUser = await createMemberUser(user, 990001);
        const { id } = await requestPayout(user);
        const before = await User.findOneBy({ id: user.id });
        const update = toWebResponse(memberUser);
        respondWith(update);

        expect(await syncService.sync(before)).to.be.true;
        const unchanged = await User.findOneBy({ id: user.id });
        expect(unchanged).to.deep.include({ active: false, version: before.version, updatedAt: before.updatedAt });
        expect(await syncEntries(user.id)).to.equal(0);

        respondWith({ ...update, given_name: 'Renamed' });
        await syncService.sync(unchanged);
        expect(await User.findOneBy({ id: user.id })).to.deep.include({ active: false, firstName: 'Renamed' });
        expect(await syncEntries(user.id)).to.equal(1);

        await new PayoutRequestService().updateStatus(id, PayoutRequestState.APPROVED, user, {
          amount: 500, currency: 'EUR', precision: 2,
        });
        await syncService.sync(unchanged);
        expect((await User.findOneBy({ id: user.id })).active).to.be.true;
      });

      it('should not undo a request that is made after the user was loaded', async () => {
        const user = await (await (await UserFactory()).addBalance(500)).get();
        const memberUser = await createMemberUser(user, 990002);
        const update = { ...toWebResponse(memberUser), given_name: 'Renamed' };
        membersApiStub.membersLidnrGet.callsFake(async () => {
          await requestPayout(user);
          return { data: { data: update } } as any;
        });

        await syncService.sync(user);

        expect(await User.findOneBy({ id: user.id })).to.deep.include({ active: false, firstName: 'Renamed' });
      });
    });

    describe('down', () => {
      it('should correctly delete the user', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await syncService.down(memberUser.user);
            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            expect(dbUser.active).to.be.false;
            expect(dbUser.deleted).to.be.true;
            expect(dbUser.canGoIntoDebt).to.be.false;

            const entry = await AuditLogEntry.findOne({
              where: {
                action: AuditAction.USER_DELETE,
                entityType: AuditEntityType.USER,
                entityId: String(memberUser.user.id),
              },
            });
            expect(entry).to.not.be.null;
            expect(entry.systemActor).to.equal(SystemActor.GEWISDB_SYNC);
            expect(entry.changes).to.deep.equal({ type: 'MEMBER' });
          },
        );
      });
      it('should free the NFC card of the deleted user', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(2),
          async (user: User, nextHolder: User) => {
            const nfcCode = 'syncDeletedUserNfc';
            const memberUser = await createMemberUser(user, user.id);
            await NfcAuthenticator.save({ userId: user.id, nfcCode });

            await syncService.down(memberUser.user);
            expect(await NfcAuthenticator.existsBy({ userId: user.id })).to.be.false;

            await new AuthenticationService()
              .setUserAuthenticationNfc(nextHolder, nfcCode, NfcAuthenticator, nextHolder);
            expect(await NfcAuthenticator.existsBy({ userId: nextHolder.id, nfcCode })).to.be.true;
          },
        );
      });
      it('should not delete the user if allowGewisSyncDelete is false', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', false);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await syncService.down(memberUser.user);
            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            expect(dbUser.active).to.be.true;
            expect(dbUser.deleted).to.be.false;
            expect(dbUser.canGoIntoDebt).to.be.true;
            expect(rootStubs.queueAdd.callCount).to.be.equal(0);
          },
        );
      });
      it('should not delete the user if balance is non-zero', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await generateBalance(100, memberUser.user.id);
            await syncService.down(memberUser.user);
            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            expect(dbUser.active).to.be.false;
            expect(dbUser.deleted).to.be.false;
            expect(dbUser.canGoIntoDebt).to.be.false;
            expect(rootStubs.queueAdd.callCount).to.be.equal(1);

            const entry = await AuditLogEntry.findOne({
              where: {
                action: AuditAction.USER_UPDATE,
                entityType: AuditEntityType.USER,
                entityId: String(memberUser.user.id),
              },
            });
            expect(entry).to.not.be.null;
            expect(entry.systemActor).to.equal(SystemActor.GEWISDB_SYNC);
            expect(entry.changes.active).to.deep.equal({ before: true, after: false });
            expect(entry.changes.canGoIntoDebt).to.deep.equal({ before: true, after: false });
          },
        );
      });
      it('should not send an email twice to the user', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await generateBalance(100, memberUser.user.id);
            await syncService.down(memberUser.user);

            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            await syncService.down(dbUser);
            expect(rootStubs.queueAdd.callCount).to.be.equal(1);
          },
        );
      });
      [true, false].forEach((active) => {
        it(`should ${active ? '' : 'not '}notify a user who became ${active ? 'active' : 'inactive'} after the sync loaded them`, async () => {
          await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
          await inUserContext(
            await (await UserFactory()).clone(1),
            async (user: User) => {
              await createMemberUser(user, user.id);
              await generateBalance(100, user.id);
              await User.update(user.id, { active: !active });
              const loaded = await User.findOneByOrFail({ id: user.id });
              await User.update(user.id, { active });

              await syncService.down(loaded);

              expect((await User.findOneByOrFail({ id: user.id })).active).to.be.false;
              expect(rootStubs.queueAdd.callCount).to.equal(active ? 1 : 0);
            },
          );
        });
      });
      it('should not fail or notify when the user was removed during the sync', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await generateBalance(100, memberUser.user.id);
            sandbox.stub(UserService.prototype, 'closeUser').resolves(undefined);
            // eslint-disable-next-line @typescript-eslint/dot-notation -- `logger` is private
            const errorStub = sandbox.stub(syncService['logger'], 'error');

            await syncService.down(memberUser.user);

            expect(errorStub.called).to.be.false;
            expect(rootStubs.queueAdd.callCount).to.be.equal(0);
          },
        );
      });
      it('should not send an email to the use if balance is 0r', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await syncService.down(memberUser.user);
            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            expect(dbUser.active).to.be.false;
            expect(dbUser.deleted).to.be.true;
            expect(dbUser.canGoIntoDebt).to.be.false;
            expect(rootStubs.queueAdd.callCount).to.be.equal(0);
          });
      });

      it('should not delete the user in dry-run mode', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            const originalActive = user.active;
            const originalDeleted = user.deleted;
            const originalCanGoIntoDebt = user.canGoIntoDebt;

            await syncService.down(memberUser.user, true);
            
            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            expect(dbUser.active).to.eq(originalActive);
            expect(dbUser.deleted).to.eq(originalDeleted);
            expect(dbUser.canGoIntoDebt).to.eq(originalCanGoIntoDebt);
            expect(rootStubs.queueAdd.callCount).to.be.equal(0);
            expect(await AuditLogEntry.count({
              where: { entityId: String(memberUser.user.id) },
            })).to.equal(0);
          },
        );
      });

      it('should not send email in dry-run mode even with non-zero balance', async () => {
        await serverSettingsStore.setSetting('allowGewisSyncDelete', true);
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (user: User) => {
            const memberUser = await createMemberUser(user, user.id);
            await generateBalance(100, memberUser.user.id);
            
            const originalActive = user.active;
            const originalDeleted = user.deleted;
            const originalCanGoIntoDebt = user.canGoIntoDebt;

            await syncService.down(memberUser.user, true);
            
            const dbUser = await User.findOne({ where: { id: memberUser.user.id } });
            expect(dbUser.active).to.eq(originalActive);
            expect(dbUser.deleted).to.eq(originalDeleted);
            expect(dbUser.canGoIntoDebt).to.eq(originalCanGoIntoDebt);
            expect(rootStubs.queueAdd.callCount).to.be.equal(0);
            expect(await AuditLogEntry.count({
              where: { entityId: String(memberUser.user.id) },
            })).to.equal(0);
          },
        );
      });
    });
  });
});