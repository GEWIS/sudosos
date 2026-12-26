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

/* eslint-disable @typescript-eslint/dot-notation -- Calls private methods through bracket notation */

import User, { UserType } from '../../../../src/entity/user/user';
import { EntityManager } from 'typeorm';
import { AppDataSource } from '../../../../src/database/app-data-source';
import {
  defaultAfter,
  defaultBefore,
  DefaultContext, restoreLDAPEnv,
  setDefaultLDAPEnv,
  storeLDAPEnv,
} from '../../../helpers/test-helpers';
import LdapSyncService from '../../../../src/service/sync/user/ldap-sync-service';
import Config from '../../../../src/config';
import { expect } from 'chai';
import LDAPAuthenticator from '../../../../src/entity/authenticator/ldap-authenticator';
import OrganMembership from '../../../../src/entity/organ/organ-membership';
import sinon from 'sinon';
import { Client, EqualityFilter } from 'ldapts';
import {
  LDAPGroup, LDAPResponse, LDAPResult, LDAPUser,
} from '../../../../src/helpers/ad';
import { INTEGRATION_USER, inUserContext, ORGAN_USER, UserFactory } from '../../../helpers/user-factory';
import ADService from '../../../../src/service/ad-service';
import RBACService from '../../../../src/service/rbac-service';
import Role from '../../../../src/entity/rbac/role';
import BalanceService from '../../../../src/service/balance-service';
import UserService from '../../../../src/service/user-service';
import { OpenDepositsError } from '../../../../src/errors';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../../src/entity/audit/audit-log-entry';
import AssignedRole from '../../../../src/entity/rbac/assigned-role';
import RoleManager from '../../../../src/rbac/role-manager';

export function stubGroupSearch(stub: sinon.SinonStub, baseDN: string, returns: any, stubs: sinon.SinonStub[]) {
  stub.withArgs(baseDN, {
    filter: '(CN=*)',
    explicitBufferAttributes: ['objectGUID'],
  }).resolves(returns);
  stubs.push(stub);
}

export function stubMemberSearch(stub: sinon.SinonStub, dn: string, returns: any, stubs: sinon.SinonStub[]) {
  stub.withArgs(process.env.LDAP_BASE, {
    filter: `(&(objectClass=user)(objectCategory=person)(memberOf:1.2.840.113556.1.4.1941:=${dn}))`,
    explicitBufferAttributes: ['objectGUID'],
  }).resolves(returns);
  stubs.push(stub);
}

export function stubGUIDSearch(stub: sinon.SinonStub, value: Buffer, returns: any, stubs: sinon.SinonStub[]) {
  stub.withArgs(process.env.LDAP_BASE, {
    filter: new EqualityFilter({
      attribute: 'objectGUID',
      value,
    }),
    explicitBufferAttributes: ['objectGUID'],
  }).resolves(returns);
  stubs.push(stub);
}

export async function addLDAPAuthenticator(UUID: Buffer, user: User) {
  expect(await AppDataSource.manager.findOne(LDAPAuthenticator, {
    where: { UUID },
  })).to.be.null;

  return AppDataSource.manager.save(LDAPAuthenticator, {
    UUID,
    user,
  });
}

describe('LdapSyncService', () => {
  let ctx: DefaultContext;

  let ldapEnvVariables: { [key: string]: any; } = {};

  beforeAll(async () => {
    ctx = {
      ...(await defaultBefore()),
    };

    ldapEnvVariables = storeLDAPEnv();
    setDefaultLDAPEnv();
  });

  afterAll(async () => {
    restoreLDAPEnv(ldapEnvVariables);
    await defaultAfter(ctx);
  });

  let stubs: sinon.SinonStub[] = [];

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  describe('guard function', () => {
    it('should return false for unbound ORGAN, INTEGRATION, and LOCAL_USER accounts', async () => {
      await inUserContext(
        await (await UserFactory()).clone(3),
        async (organ: User, integration: User, local: User) => {
          organ.type = UserType.ORGAN;
          integration.type = UserType.INTEGRATION;
          local.type = UserType.LOCAL_USER;
          await User.save(organ);
          await User.save(integration);
          await User.save(local);

          const ldapSyncService = new LdapSyncService(ctx.roleManager);
          expect(await ldapSyncService.guard(organ)).to.be.false;
          expect(await ldapSyncService.guard(integration)).to.be.false;
          expect(await ldapSyncService.guard(local)).to.be.false;
        },
      );
    });
    it('should return true for ORGAN and INTEGRATION accounts with an LDAPAuthenticator', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (organ: User, integration: User) => {
          organ.type = UserType.ORGAN;
          integration.type = UserType.INTEGRATION;
          await User.save([organ, integration]);

          await AppDataSource.manager.save(LDAPAuthenticator, [
            { UUID: Buffer.from('aa01', 'hex'), user: organ },
            { UUID: Buffer.from('aa02', 'hex'), user: integration },
          ]);

          const ldapSyncService = new LdapSyncService(ctx.roleManager);
          expect(await ldapSyncService.guard(organ)).to.be.true;
          expect(await ldapSyncService.guard(integration)).to.be.true;
        },
      );
    });
    it('should only return true for MEMBERS if they have an LDAPAuthenticator', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (member: User) => {
          const ldapSyncService = new LdapSyncService(ctx.roleManager);
          expect(await ldapSyncService.guard(member)).to.be.false;

          await AppDataSource.manager.save(LDAPAuthenticator, {
            UUID: Buffer.from('1234', 'hex'),
            user: member,
          });

          expect(await ldapSyncService.guard(member)).to.be.true;
        },
      );
    });
  });

  describe('ldap functions', () => {
    let ldapSyncService: LdapSyncService;
    let searchStub: sinon.SinonStub;
    let unbindStub: sinon.SinonStub;

    beforeEach(() => {
      searchStub = sinon.stub();
      unbindStub = sinon.stub().resolves();
      const fakeClient = {
        search: searchStub,
        unbind: unbindStub,
      } as unknown as Client;
      ldapSyncService = new LdapSyncService(
        ctx.roleManager,
        undefined,
        undefined,
        async () => fakeClient,
      );
    });

    afterEach(async () => {
      await ldapSyncService.post();
    });
    


    function userIsAsExpected(user: User, ldapUser: LDAPUser) {
      expect(user.firstName).to.be.equal(ldapUser.displayName);
      expect(user.lastName).to.be.equal('');
      expect(user.canGoIntoDebt).to.be.false;
      expect(user.tosRequired).to.be.equal(false);
      expect(user.active).to.be.true;
    }

    describe('sync function', () => {
      it('should return false if user no AD entry matching the LDAPAuthenticator UUID', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (member: User) => {
            const UUID = Buffer.from('4321', 'hex');
            expect(await ldapSyncService.guard(member)).to.be.false;
            stubGUIDSearch(searchStub, UUID, { searchReferences: [], searchEntries: [] }, []);
            await ldapSyncService.pre();

            await addLDAPAuthenticator(UUID, member);
            expect(await ldapSyncService.sync(member)).to.be.false;
          },
        );
      });
      it('should return true if user has AD entry matching the LDAPAuthenticator UUID', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (member: User) => {
            const UUID = Buffer.from('4444', 'hex');
            await addLDAPAuthenticator(UUID, member);

            stubGUIDSearch(searchStub, UUID, { searchReferences: [], searchEntries: [{ member }] }, []);
            await ldapSyncService.pre();

            expect(await ldapSyncService.sync(member)).to.be.true;
          },
        );
      });
      it('should return true and update user if user is of type ORGAN with known LDAPAuthenticator', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from('8989', 'hex');
            await addLDAPAuthenticator(UUID, organ);

            // Intentionally "mess up" the user
            await AppDataSource.manager.update(User, organ.id, {
              firstName: 'Wrong',
              lastName: 'Wrong',
              canGoIntoDebt: true,
              tosRequired: true,
              active: false,
            });

            const displayName = `${organ.firstName} Updated`;
            stubGUIDSearch(searchStub, UUID, {
              searchReferences: [], searchEntries: [{
                displayName,
              }],
            }, []);

            await ldapSyncService.pre();
            expect(await ldapSyncService.sync(organ)).to.be.true;
            const dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            userIsAsExpected(dbUser, { displayName } as LDAPUser);
          },
        );
      });

      it('should return true but not update user in dry-run mode', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from('9999', 'hex');
            await addLDAPAuthenticator(UUID, organ);

            // Intentionally "mess up" the user and snapshot the 'wrong' values
            await AppDataSource.manager.update(User, organ.id, {
              firstName: 'Wrong',
              lastName: 'Wrong',
              canGoIntoDebt: true,
              tosRequired: true,
              active: false,
            });
            const dbUserBefore = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            const messedUpState = {
              firstName: dbUserBefore.firstName,
              lastName: dbUserBefore.lastName,
              canGoIntoDebt: dbUserBefore.canGoIntoDebt,
              tosRequired: dbUserBefore.tosRequired,
              active: dbUserBefore.active,
            };

            const displayName = `${organ.firstName} Updated`;
            stubGUIDSearch(searchStub, UUID, {
              searchReferences: [], searchEntries: [{
                displayName,
              }],
            }, []);

            const userBefore = {
              firstName: organ.firstName,
              lastName: organ.lastName,
              canGoIntoDebt: organ.canGoIntoDebt,
              tosRequired: organ.tosRequired,
              active: organ.active,
            };

            await ldapSyncService.pre();
            expect(await ldapSyncService.sync(organ, true)).to.be.true;
            
            // The user in the database should remain unchanged from the 'messed up' values
            const dbUserAfter = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUserAfter.firstName).to.eq(messedUpState.firstName);
            expect(dbUserAfter.lastName).to.eq(messedUpState.lastName);
            expect(dbUserAfter.canGoIntoDebt).to.eq(messedUpState.canGoIntoDebt);
            expect(dbUserAfter.tosRequired).to.eq(messedUpState.tosRequired);
            expect(dbUserAfter.active).to.eq(messedUpState.active);

            // The in-memory entity must keep its original values too
            expect(organ.firstName).to.eq(userBefore.firstName);
            expect(organ.lastName).to.eq(userBefore.lastName);
            expect(organ.canGoIntoDebt).to.eq(userBefore.canGoIntoDebt);
            expect(organ.tosRequired).to.eq(userBefore.tosRequired);
            expect(organ.active).to.eq(userBefore.active);

            expect(await AuditLogEntry.count({
              where: { action: AuditAction.USER_UPDATE, entityId: String(organ.id) },
            })).to.equal(0);
          },
        );
      });
      it('should record a USER_UPDATE audit entry when an organ changes', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from('4545', 'hex');
            await addLDAPAuthenticator(UUID, organ);
            const displayName = 'LDAP Audited Organ';
            stubGUIDSearch(searchStub, UUID, {
              searchReferences: [], searchEntries: [{ displayName }],
            }, []);

            await ldapSyncService.pre();
            expect(await ldapSyncService.sync(organ)).to.be.true;

            const entry = await AuditLogEntry.findOne({
              where: {
                action: AuditAction.USER_UPDATE,
                entityType: AuditEntityType.USER,
                entityId: String(organ.id),
              },
            });
            expect(entry).to.not.be.null;
            expect(entry.systemActor).to.equal(SystemActor.LDAP_SYNC);
            expect(entry.changes).to.deep.equal({
              firstName: { changed: true },
              lastName: { changed: true },
            });
          },
        );
      });
      it('should not record a USER_UPDATE audit entry when the organ is unchanged', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from('4646', 'hex');
            organ.lastName = '';
            organ.canGoIntoDebt = false;
            organ.tosRequired = false;
            organ.active = true;
            await AppDataSource.manager.save(organ);
            await addLDAPAuthenticator(UUID, organ);
            stubGUIDSearch(searchStub, UUID, {
              searchReferences: [], searchEntries: [{ displayName: organ.firstName }],
            }, []);

            await ldapSyncService.pre();
            expect(await ldapSyncService.sync(organ)).to.be.true;

            expect(await AuditLogEntry.count({
              where: { action: AuditAction.USER_UPDATE, entityId: String(organ.id) },
            })).to.equal(0);
          },
        );
      });
      it('should return true and update user if user is of type INTEGRATION with known LDAPAuthenticator', async () => {
        await inUserContext(
          await (await UserFactory(await INTEGRATION_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from('4141', 'hex');
            await addLDAPAuthenticator(UUID, organ);

            // Intentionally "mess up" the user
            await AppDataSource.manager.update(User, organ.id, {
              firstName: 'Wrong',
              lastName: 'Wrong',
              canGoIntoDebt: true,
              tosRequired: true,
              active: false,
            });

            const displayName = `${organ.firstName} Updated`;
            stubGUIDSearch(searchStub, UUID, {
              searchReferences: [], searchEntries: [{
                displayName,
              }],
            }, []);

            await ldapSyncService.pre();
            expect(await ldapSyncService.sync(organ)).to.be.true;
            const dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            userIsAsExpected(dbUser, { displayName } as LDAPUser);
          },
        );
      });
      it('should return false if user has no LDAPAuthenticator', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (member: User) => {
            expect(await ldapSyncService.sync(member)).to.be.false;
          },
        );
      });
    });

    describe('down function', () => {
      it('should remove the LDAPAuthenticator for the given user', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (member: User) => {
            const UUID = Buffer.from((member.id.toString().length % 2 ? '0' : '') + member.id.toString(), 'hex');
            expect(await ldapSyncService.guard(member)).to.be.false;
            stubGUIDSearch(searchStub, UUID, { searchReferences: [], searchEntries: [] }, []);
            await ldapSyncService.pre();

            await addLDAPAuthenticator(UUID, member);
            expect(await ldapSyncService.sync(member)).to.be.false;

            await ldapSyncService.down(member);
            const auth = await LDAPAuthenticator.findOne({ where: { UUID } });
            expect(auth).to.be.null;

            const entry = await AuditLogEntry.findOne({
              where: {
                action: AuditAction.USER_DELETE_AUTHENTICATOR,
                entityType: AuditEntityType.USER,
                entityId: String(member.id),
              },
            });
            expect(entry).to.not.be.null;
            expect(entry.systemActor).to.equal(SystemActor.LDAP_SYNC);
            expect(entry.changes).to.deep.equal({ authenticator: 'ldap' });
          },
        );
      });
      it('should set INTEGRATION and ORGAN users with zero balance to deleted and inactive', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from((organ.id.toString().length % 2 ? '0' : '') + organ.id.toString(), 'hex');
            expect(await ldapSyncService.guard(organ)).to.be.false;
            stubGUIDSearch(searchStub, UUID, { searchReferences: [], searchEntries: [] }, []);
            await ldapSyncService.pre();

            await addLDAPAuthenticator(UUID, organ);
            expect(await ldapSyncService.guard(organ)).to.be.true;
            expect(await ldapSyncService.sync(organ)).to.be.false;

            const [member] = await (await UserFactory()).clone(1);
            await AppDataSource.manager.save(OrganMembership, {
              userId: member.id,
              organId: organ.id,
              index: 0,
            });

            await ldapSyncService.down(organ);
            const auth = await LDAPAuthenticator.findOne({ where: { UUID } });
            expect(auth).to.be.null;

            const dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUser.deleted).to.be.true;
            expect(dbUser.active).to.be.false;
            expect(dbUser.canGoIntoDebt).to.be.false;
            const membership = await AppDataSource.manager.findOne(OrganMembership, {
              where: { organId: organ.id, userId: member.id },
            });
            expect(membership).to.be.null;

            const entries = await AuditLogEntry.find({
              where: { entityType: AuditEntityType.USER, entityId: String(organ.id) },
            });
            const deletedEntry = entries.find((e) => e.action === AuditAction.USER_DELETE);
            expect(deletedEntry).to.not.be.undefined;
            expect(deletedEntry.systemActor).to.equal(SystemActor.LDAP_SYNC);
            expect(deletedEntry.changes).to.deep.equal({ type: 'ORGAN' });
            expect(entries.some((e) => e.action === AuditAction.USER_DELETE_AUTHENTICATOR)).to.be.true;
            const membershipEntry = entries.find((e) => e.action === AuditAction.ORGAN_UPDATE_MEMBERS);
            expect(membershipEntry).to.not.be.undefined;
            expect(membershipEntry.systemActor).to.equal(SystemActor.LDAP_SYNC);
          },
        );
      });

      it('should deactivate ORGAN user with positive balance without deleting', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from((organ.id.toString().length % 2 ? '0' : '') + organ.id.toString(), 'hex');
            await addLDAPAuthenticator(UUID, organ);
            await AppDataSource.manager.update(User, organ.id, { active: true, canGoIntoDebt: true });

            const [member] = await (await UserFactory()).clone(1);
            await AppDataSource.manager.save(OrganMembership, {
              userId: member.id,
              organId: organ.id,
              index: 0,
            });

            const balanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
              .resolves({ amount: { amount: 500, currency: 'EUR', precision: 2 } } as any);
            stubs.push(balanceStub);

            await ldapSyncService.down(organ);

            expect(await LDAPAuthenticator.findOne({ where: { UUID } })).to.be.null;
            expect(await AppDataSource.manager.findOne(OrganMembership, {
              where: { organId: organ.id, userId: member.id },
            })).to.be.null;

            const dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUser.deleted).to.be.false;
            expect(dbUser.active).to.be.false;
            expect(dbUser.canGoIntoDebt).to.be.false;

            const entry = await AuditLogEntry.findOne({
              where: {
                action: AuditAction.USER_UPDATE,
                entityType: AuditEntityType.USER,
                entityId: String(organ.id),
              },
            });
            expect(entry).to.not.be.null;
            expect(entry.systemActor).to.equal(SystemActor.LDAP_SYNC);
            expect(entry.changes).to.deep.equal({
              active: { before: true, after: false },
              canGoIntoDebt: { before: true, after: false },
            });
          },
        );
      });

      it('should deactivate ORGAN user with negative balance without deleting', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from((organ.id.toString().length % 2 ? '0' : '') + organ.id.toString(), 'hex');
            await addLDAPAuthenticator(UUID, organ);
            await AppDataSource.manager.update(User, organ.id, { active: true, canGoIntoDebt: true });

            const balanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
              .resolves({ amount: { amount: -250, currency: 'EUR', precision: 2 } } as any);
            stubs.push(balanceStub);

            await ldapSyncService.down(organ);

            const dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUser.deleted).to.be.false;
            expect(dbUser.active).to.be.false;
            expect(dbUser.canGoIntoDebt).to.be.false;
          },
        );
      });

      it('should soft-delete a deactivated ORGAN user on a subsequent down once balance is zero', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from((organ.id.toString().length % 2 ? '0' : '') + organ.id.toString(), 'hex');
            await addLDAPAuthenticator(UUID, organ);
            await AppDataSource.manager.update(User, organ.id, { active: true, canGoIntoDebt: true });

            const balanceStub = sinon.stub(BalanceService.prototype, 'getBalance');
            stubs.push(balanceStub);
            balanceStub.resolves({ amount: { amount: 100, currency: 'EUR', precision: 2 } } as any);

            await ldapSyncService.down(organ);
            let dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUser.deleted).to.be.false;
            expect(dbUser.active).to.be.false;

            balanceStub.resolves({ amount: { amount: 0, currency: 'EUR', precision: 2 } } as any);
            await ldapSyncService.down(dbUser);
            dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUser.deleted).to.be.true;
            expect(dbUser.active).to.be.false;
            expect(dbUser.canGoIntoDebt).to.be.false;
          },
        );
      });

      it('should deactivate ORGAN user with zero balance when an open deposit blocks deletion', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from((organ.id.toString().length % 2 ? '0' : '') + organ.id.toString(), 'hex');
            await addLDAPAuthenticator(UUID, organ);

            const balanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
              .resolves({ amount: { amount: 0, currency: 'EUR', precision: 2 } } as any);
            stubs.push(balanceStub);

            const resolveStub = sinon.stub(UserService.prototype, 'resolveOpenDeposits');
            stubs.push(resolveStub);
            resolveStub.withArgs(organ.id).rejects(new OpenDepositsError([42]));

            const closeUserStub = sinon.stub(UserService.prototype, 'closeUser');
            stubs.push(closeUserStub);
            closeUserStub.resolves(organ);

            await ldapSyncService.down(organ);

            expect(resolveStub.calledOnceWithExactly(organ.id)).to.be.true;
            expect(closeUserStub.calledOnceWithExactly(organ.id, SystemActor.LDAP_SYNC, false, [])).to.be.true;
            // The account is closed in the transaction that also writes the audit entry.
            expect((closeUserStub.firstCall.thisValue as unknown as { manager: EntityManager }).manager.queryRunner)
              .to.not.be.undefined;
          },
        );
      });

      it('should not remove LDAPAuthenticator in dry-run mode', async () => {
        await inUserContext(
          await (await UserFactory()).clone(1),
          async (member: User) => {
            const UUID = Buffer.from((member.id.toString().length % 2 ? '0' : '') + member.id.toString(), 'hex');
            expect(await ldapSyncService.guard(member)).to.be.false;
            stubGUIDSearch(searchStub, UUID, { searchReferences: [], searchEntries: [] }, []);
            await ldapSyncService.pre();

            await addLDAPAuthenticator(UUID, member);
            expect(await ldapSyncService.sync(member)).to.be.false;

            await ldapSyncService.down(member, true);
            const auth = await LDAPAuthenticator.findOne({ where: { UUID } });
            expect(auth).to.not.be.null;
            expect(await AuditLogEntry.count({
              where: { entityId: String(member.id) },
            })).to.equal(0);
          },
        );
      });

      it('should not set users to deleted and inactive in dry-run mode', async () => {
        await inUserContext(
          await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            const UUID = Buffer.from((organ.id.toString().length % 2 ? '0' : '') + organ.id.toString(), 'hex');
            expect(await ldapSyncService.guard(organ)).to.be.false;
            stubGUIDSearch(searchStub, UUID, { searchReferences: [], searchEntries: [] }, []);
            await ldapSyncService.pre();

            await addLDAPAuthenticator(UUID, organ);
            expect(await ldapSyncService.guard(organ)).to.be.true;
            expect(await ldapSyncService.sync(organ)).to.be.false;

            const originalDeleted = organ.deleted;
            const originalActive = organ.active;

            await ldapSyncService.down(organ, true);
            const auth = await LDAPAuthenticator.findOne({ where: { UUID } });
            expect(auth).to.not.be.null;

            expect(organ.deleted).to.eq(originalDeleted);
            expect(organ.active).to.eq(originalActive);

            const dbUser = await AppDataSource.manager.findOne(User, { where: { id: organ.id } });
            expect(dbUser.deleted).to.eq(originalDeleted);
            expect(dbUser.active).to.eq(originalActive);
            expect(await AuditLogEntry.count({
              where: { entityId: String(organ.id) },
            })).to.equal(0);
          },
        );
      });
    });

    describe('pre and post functions', () => {
      it('should throw in pre when createClient returns undefined', async () => {
        const failingSyncService = new LdapSyncService(
          ctx.roleManager,
          undefined,
          undefined,
          async () => undefined,
        );
        try {
          await failingSyncService.pre();
          expect.fail('Expected pre() to throw');
        } catch (error) {
          expect(error.message).to.include('Failed to establish LDAP connection');
        }
      });

      it('should unbind in post and safely no-op when called without an active client', async () => {
        await ldapSyncService.post();
        expect(unbindStub.called).to.be.false;

        await ldapSyncService.pre();
        await ldapSyncService.post();
        expect(unbindStub.calledOnce).to.be.true;

        await ldapSyncService.post();
        expect(unbindStub.calledOnce).to.be.true;
      });
    });

    describe('fetch functions', () => {
      let mockAdService: sinon.SinonStubbedInstance<ADService>;
      beforeEach(() => {
        mockAdService = sinon.createStubInstance(ADService);
        // @ts-expect-error - `adService` is private
        ldapSyncService.adService = mockAdService;
      });
      describe('fetchSharedAccounts function', () => {
        it('should create accounts for new shared accounts', async () => {
          const sharedAccountsMock = [
            { cn: 'shared1', objectGUID: 'guid1' },
            { cn: 'shared2', objectGUID: 'guid2' },
          ];

          const unboundMock = [
            { cn: 'shared1', objectGUID: 'guid1' },
          ];

          mockAdService.getLDAPGroups.resolves(sharedAccountsMock);
          mockAdService.filterUnboundGUID.resolves(unboundMock as unknown as LDAPResponse[]);
          mockAdService.toSharedUser.resolves();

          await ldapSyncService['fetchSharedAccounts']();

          expect(mockAdService.toSharedUser.calledOnceWith(unboundMock[0] as unknown as LDAPResponse)).to.be.true;
        });
        it('should update membership of all shared accounts', async () => {
          const sharedAccountsMock = [
            { cn: 'shared1', objectGUID: 'guid1' },
            { cn: 'shared2', objectGUID: 'guid2' },
          ];
            
          mockAdService.getLDAPGroups.resolves(sharedAccountsMock);
          mockAdService.filterUnboundGUID.resolves([] as unknown as LDAPResponse[]);
          mockAdService.updateSharedAccountMembership.resolves();

          await ldapSyncService['fetchSharedAccounts']();

          expect(mockAdService.updateSharedAccountMembership.calledWith(sinon.match.any, sharedAccountsMock[0] as unknown as LDAPResponse)).to.be.true;
          expect(mockAdService.updateSharedAccountMembership.calledWith(sinon.match.any, sharedAccountsMock[1] as unknown as LDAPResponse)).to.be.true;
        });
        it('should change nothing when the shared accounts cannot be fetched', async () => {
          mockAdService.getLDAPGroups.resolves(undefined);

          await ldapSyncService['fetchSharedAccounts']();

          expect(mockAdService.filterUnboundGUID.called).to.be.false;
          expect(mockAdService.toSharedUser.called).to.be.false;
          expect(mockAdService.updateSharedAccountMembership.called).to.be.false;
        });
      });
      describe('fetchUserRoles function', () => {
        it('should update membership of all existing roles', async () => {
          const localRolesMock = [
            { cn: 'role1', objectGUID: 'guid1' },
            { cn: 'role2', objectGUID: 'guid2' },
          ];
          const rolesMock = [
            ...localRolesMock,
            { cn: 'role3', objectGUID: 'guid3' },
          ];
          
          const roles: Role[] = localRolesMock.map((r) => {
            return {
              name: r.cn,
            } as unknown as Role;
          });
          
          const stub = sinon.stub(RBACService.prototype, 'getRoles');
          stub.resolves([roles, 2]);
          stubs.push(stub);

          mockAdService.getLDAPGroups.resolves(rolesMock);
          // @ts-expect-error - `fetchUserRoles` is private
          await ldapSyncService.fetchUserRoles();

          expect(mockAdService.getLDAPGroups.calledOnceWith(sinon.match.any, process.env.LDAP_ROLE_FILTER)).to.be.true;
          expect(mockAdService.updateRoleMembership.calledWith(sinon.match.any, rolesMock[0] as unknown as LDAPResponse, sinon.match.any)).to.be.true;
          expect(mockAdService.updateRoleMembership.calledWith(sinon.match.any, rolesMock[1] as unknown as LDAPResponse, sinon.match.any)).to.be.true;
          expect(mockAdService.updateRoleMembership.calledWith(sinon.match.any, rolesMock[2] as unknown as LDAPResponse, sinon.match.any)).to.be.false;
        });
        it('should skip system default roles even when an AD group matches their name', async () => {
          const rolesMock = [
            { cn: 'customRole', objectGUID: 'guid1' },
            { cn: 'MEMBER', objectGUID: 'guid2' },
          ];

          const roles: Role[] = [
            { name: 'customRole', systemDefault: false } as unknown as Role,
            { name: 'MEMBER', systemDefault: true } as unknown as Role,
          ];

          const stub = sinon.stub(RBACService.prototype, 'getRoles');
          stub.resolves([roles, roles.length]);
          stubs.push(stub);

          mockAdService.getLDAPGroups.resolves(rolesMock);
          // @ts-expect-error - `fetchUserRoles` is private
          await ldapSyncService.fetchUserRoles();

          expect(mockAdService.updateRoleMembership.calledOnceWith(
            sinon.match.any,
            rolesMock[0] as unknown as LDAPResponse,
            sinon.match.any,
          )).to.be.true;
          expect(mockAdService.updateRoleMembership.calledWith(
            sinon.match.any,
            rolesMock[1] as unknown as LDAPResponse,
            sinon.match.any,
          )).to.be.false;
        });
        it('should record the AD group of matched roles and clear it once the group is no longer matched', async () => {
          const managedRole = await Role.save(Object.assign(new Role(), { name: 'LDAP synced role' }));
          const unmatchedRole = await Role.save(Object.assign(new Role(), { name: 'Local only role' }));
          const systemRole = await Role.save(Object.assign(new Role(), {
            name: 'LDAP system default role',
            systemDefault: true,
          }));
          try {
            mockAdService.getLDAPGroups.resolves([
              { cn: managedRole.name, objectGUID: 'guid1' },
              { cn: systemRole.name, objectGUID: 'guid2' },
            ]);
            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();

            expect((await Role.findOne({ where: { id: managedRole.id } })).ldapGroup).to.equal(managedRole.name);
            expect((await Role.findOne({ where: { id: unmatchedRole.id } })).ldapGroup).to.be.null;
            expect((await Role.findOne({ where: { id: systemRole.id } })).ldapGroup).to.be.null;

            mockAdService.getLDAPGroups.resolves([]);
            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();

            expect((await Role.findOne({ where: { id: managedRole.id } })).ldapGroup).to.be.null;
          } finally {
            await Role.remove([managedRole, unmatchedRole, systemRole]);
          }
        });
        it('should log ROLE_UPDATE when setting and clearing ldapGroup, skipping unchanged calls', async () => {
          const role = await Role.save(Object.assign(new Role(), { name: 'LDAP audited group role' }));
          try {
            mockAdService.getLDAPGroups.resolves([{ cn: role.name, objectGUID: 'guid1' }]);
            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();

            let entries = await AuditLogEntry.find({
              where: { action: AuditAction.ROLE_UPDATE, entityType: AuditEntityType.ROLE, entityId: String(role.id) },
            });
            expect(entries).to.have.length(1);
            expect(entries[0].systemActor).to.equal(SystemActor.LDAP_SYNC);
            expect(entries[0].changes).to.deep.equal({ ldapGroup: { before: null, after: role.name } });

            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();
            expect(await AuditLogEntry.count({
              where: { action: AuditAction.ROLE_UPDATE, entityType: AuditEntityType.ROLE, entityId: String(role.id) },
            })).to.equal(1);

            mockAdService.getLDAPGroups.resolves([]);
            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();
            entries = await AuditLogEntry.find({
              where: { action: AuditAction.ROLE_UPDATE, entityType: AuditEntityType.ROLE, entityId: String(role.id) },
            });
            expect(entries).to.have.length(2);
            expect(entries.some((e) => JSON.stringify(e.changes)
              === JSON.stringify({ ldapGroup: { before: role.name, after: null } }))).to.be.true;
          } finally {
            await AuditLogEntry.delete({ entityId: String(role.id) });
            await Role.remove(role);
          }
        });
        it('should keep the recorded AD groups when the AD groups cannot be fetched', async () => {
          const managedRole = await Role.save(Object.assign(new Role(), {
            name: 'LDAP synced role',
            ldapGroup: 'LDAP synced role',
          }));
          try {
            mockAdService.getLDAPGroups.resolves(undefined);
            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();

            expect((await Role.findOne({ where: { id: managedRole.id } })).ldapGroup).to.equal(managedRole.name);
          } finally {
            await Role.remove(managedRole);
          }
        });
        it('should sync an AD group into a role differing only in case and keep the marker on repeat', async () => {
          const [member, actor] = await User.save([
            Object.assign(new User(), {
              firstName: 'Board Member', type: UserType.MEMBER, active: true, deleted: false, tosRequired: false,
            }),
            Object.assign(new User(), {
              firstName: 'Board Actor', type: UserType.LOCAL_USER, active: true, deleted: false, tosRequired: false,
            }),
          ]);
          const role = await Role.save(Object.assign(new Role(), { name: 'Board' }));
          try {
            mockAdService.getLDAPGroups.resolves([
              { cn: 'BOARD', objectGUID: 'guid1', dn: 'CN=BOARD,OU=Roles' },
            ]);
            mockAdService.updateRoleMembership.callsFake(async (
              _client: Client, ldapRole: LDAPGroup, roleManager: RoleManager,
            ) => {
              await roleManager.setRoleUsers([member], ldapRole.cn, SystemActor.LDAP_SYNC);
            });

            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();

            expect(await AssignedRole.findOne({ where: { roleId: role.id, userId: member.id } })).to.not.be.null;
            expect((await Role.findOne({ where: { id: role.id } })).ldapGroup).to.equal('BOARD');
            const auditCount = await AuditLogEntry.count({
              where: { entityType: AuditEntityType.ROLE, entityId: String(role.id) },
            });
            expect(auditCount).to.equal(2);

            // @ts-expect-error - `fetchUserRoles` is private
            await ldapSyncService.fetchUserRoles();
            expect(await AuditLogEntry.count({
              where: { entityType: AuditEntityType.ROLE, entityId: String(role.id) },
            })).to.equal(auditCount);

            const kept = await new RBACService().updateRole(role.id, { name: 'board' }, actor);
            expect(kept.name).to.equal('board');
            expect(kept.ldapGroup).to.equal('BOARD');

            const cleared = await new RBACService().updateRole(role.id, { name: 'Renamed board' }, actor);
            expect(cleared.name).to.equal('Renamed board');
            expect(cleared.ldapGroup).to.be.null;
          } finally {
            await AuditLogEntry.delete({ entityType: AuditEntityType.ROLE, entityId: String(role.id) });
            await Role.remove(role);
            await User.remove([member, actor]);
          }
        });
      });
      describe('fetchServiceAccounts function', () => {
        it('should create accounts for new service accounts', async () => {
          const newResult = {
            cn: 'service3',
            objectGUID: 'guid1',
          } as unknown as LDAPResult;

          const ldapResults: LDAPResult[] = [
            { cn: 'service1', objectGUID: 'guid1' },
            { cn: 'service2', objectGUID: 'guid2' },
            newResult,
          ] as unknown as LDAPResult[];

          const serviceAccountsMock = {
            searchEntries: ldapResults,
            searchReferences: [] as string[],
          };

          mockAdService.getLDAPGroupMembers.resolves(serviceAccountsMock);
          mockAdService.filterUnboundGUID.resolves([newResult]);
          // @ts-expect-error - `fetchServiceAccounts` is private
          await ldapSyncService.fetchServiceAccounts();

          expect(mockAdService.getLDAPGroupMembers.calledOnceWith(sinon.match.any, Config.get().ldap.serviceAccountFilter)).to.be.true;
          expect(mockAdService.toServiceAccount.calledWith(ldapResults[0] as unknown as LDAPUser)).to.be.false;
          expect(mockAdService.toServiceAccount.calledWith(ldapResults[1] as unknown as LDAPUser)).to.be.false;
          expect(mockAdService.toServiceAccount.calledWith(ldapResults[2] as unknown as LDAPUser)).to.be.true;
        });
      });
      describe('fetch function', () => {
        it('should run all sync functions', async () => {
          setDefaultLDAPEnv();
          // @ts-expect-error - `fetchSharedAccounts` is private
          ldapSyncService.fetchSharedAccounts = sinon.stub().resolves();
          // @ts-expect-error - `fetchUserRoles` is private
          ldapSyncService.fetchUserRoles = sinon.stub().resolves();
          // @ts-expect-error - `fetchServiceAccounts` is private
          ldapSyncService.fetchServiceAccounts = sinon.stub().resolves();

          const result = await ldapSyncService.fetch();
          expect(result).to.be.undefined;
        });
      });
    });
  });
});
