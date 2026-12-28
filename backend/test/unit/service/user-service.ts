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
import { DataSource, QueryFailedError } from 'typeorm';
import Dinero from 'dinero.js';
import UserService, {
  AcceptTosResult, FinancialMutation, FinancialMutationKind, FinancialMutationsFilterParams,
} from '../../../src/service/user-service';
import { CreateUserRequest } from '../../../src/controller/request/user-request';
import { parseGetFinancialMutationsFilters, parseGetUsersFilters } from '../../../src/controller/request/filters/user-filters';
import { decodeFinancialMutationCursor, encodeFinancialMutationCursor } from '../../../src/helpers/financial-mutation-cursor';
import {
  ConflictError, InvalidStateTransitionError, NotFoundError, OpenDepositsError, UnknownFinancialMutationCursorError,
} from '../../../src/errors';
import User, { LocalUserTypes, TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import TermsOfServiceService from '../../../src/service/terms-of-service-service';
import TermsOfServiceAcceptance from '../../../src/entity/user/terms-of-service-acceptance';
import WelcomeWithReset from '../../../src/mailer/messages/welcome-with-reset';
import WelcomeToSudosos from '../../../src/mailer/messages/welcome-to-sudosos';
import Task from '../../../src/entity/task';
import TaskRunner from '../../../src/workers/task-runner';
import Mailer from '../../../src/mailer';
import AuthenticationService from '../../../src/service/authentication-service';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import {
  UserSeeder, PointOfSaleSeeder, ContainerSeeder, ProductSeeder, VatGroupSeeder,
  ProductCategorySeeder, TransactionSeeder, TransferSeeder, PayoutRequestSeeder,
} from '../../seed';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import Role from '../../../src/entity/rbac/role';
import BalanceService from '../../../src/service/balance-service';
import MemberUser from '../../../src/entity/user/member-user';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import { RequestWithToken } from '../../../src/middleware/token-middleware';
import Transaction from '../../../src/entity/transactions/transaction';
import Transfer, { TransferCategory } from '../../../src/entity/transactions/transfer';
import WriteOff from '../../../src/entity/transactions/write-off';
import TransactionService from '../../../src/service/transaction-service';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import UserTypeUpdatedWithReset from '../../../src/mailer/messages/user-type-updated-with-reset';
import UserTypeUpdated from '../../../src/mailer/messages/user-type-updated';
import LocalAuthenticator from '../../../src/entity/authenticator/local-authenticator';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import NotificationLog from '../../../src/entity/notifications/notification-log';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import PayoutRequestService from '../../../src/service/payout-request-service';
import { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import Wrapped from '../../../src/entity/wrapped';
import WrappedService from '../../../src/service/wrapped-service';
import { StripeFactory } from '../../../src/service/stripe-service';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import PaymentRequestService from '../../../src/service/payment-request-service';
import type BalanceResponse from '../../../src/controller/response/balance-response';
import { StripeClientStubs, stubStripeClient } from '../../helpers/stripe-helpers';

describe('UserService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource;
    users: User[];
    roles: Role[];
    organs: User[];
    pointsOfSale: PointOfSale[];
    pointOfSaleUsers: User[];
    transactions: Transaction[];
    transfers: Transfer[];
  };
  let sendStub: sinon.SinonStub;
  let createResetTokenStub: sinon.SinonStub;

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const organs = users.filter((u) => u.type === UserType.ORGAN);
    const memberUsers = users.filter((u) => u.type === UserType.MEMBER);
    await new UserSeeder().seedMemberAuthenticators(memberUsers, organs);
    await new UserSeeder().seedHashAuthenticator(users, LocalAuthenticator, users.length);

    const role1 = await Role.save({ name: 'TestRole1', systemDefault: false } as Role);
    const role2 = await Role.save({ name: 'TestRole2', systemDefault: false } as Role);

    // Create point of sale for testing pointOfSaleId filter
    const categories = await new ProductCategorySeeder().seed();
    const vatGroups = await new VatGroupSeeder().seed();
    const { productRevisions } = await new ProductSeeder().seed(users, categories, vatGroups);
    const { containerRevisions } = await new ContainerSeeder().seed(users, productRevisions);
    const { pointsOfSale, pointOfSaleUsers, pointOfSaleRevisions } = await new PointOfSaleSeeder().seed(users, containerRevisions);

    // Seed transactions and transfers for getUserFinancialMutations tests
    const begin = new Date('2020-01-01');
    const end = new Date('2024-12-31');
    const { transactions } = await new TransactionSeeder().seed(users, pointOfSaleRevisions, begin, end);
    const transfers = await new TransferSeeder().seed(users, begin, end);

    ctx = {
      connection,
      users,
      roles: [role1, role2],
      organs,
      pointsOfSale,
      pointOfSaleUsers,
      transactions,
      transfers,
    };
  });

  beforeEach(async () => {
    await Task.clear();
    sendStub = sinon.stub().resolves();
    sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as any);

    createResetTokenStub = sinon.stub(AuthenticationService.prototype, 'createResetToken')
      .resolves({ token: 'reset-token' } as any);
  });

  afterEach(() => {
    sinon.restore();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('parseGetUsersFilters', () => {
    it('should parse all filter parameters correctly', () => {
      const req = {
        query: {
          search: 'test search',
          active: 'true',
          ofAge: 'false',
          id: '123',
          deleted: 'true',
          type: 'MEMBER',
          organ: '456',
          assignedRoleIds: ['1', '2'],
        },
      } as any as RequestWithToken;

      const filters = parseGetUsersFilters(req);

      expect(filters.search).to.equal('test search');
      expect(filters.active).to.be.true;
      expect(filters.ofAge).to.be.false;
      expect(filters.id).to.equal(123);
      expect(filters.deleted).to.be.true;
      expect(filters.type).to.equal(UserType.MEMBER);
      expect(filters.organId).to.equal(456);
      expect(filters.assignedRoleIds).to.deep.equal([1, 2]);
    });

    it('should handle single assignedRoleId', () => {
      const req = {
        query: {
          assignedRoleIds: '1',
        },
      } as any as RequestWithToken;

      const filters = parseGetUsersFilters(req);

      expect(filters.assignedRoleIds).to.deep.equal([1]);
    });

    it('should handle missing optional parameters', () => {
      const req = {
        query: {},
      } as any as RequestWithToken;

      const filters = parseGetUsersFilters(req);

      expect(filters.search).to.be.undefined;
      expect(filters.active).to.be.undefined;
      expect(filters.ofAge).to.be.undefined;
      expect(filters.id).to.be.undefined;
      expect(filters.deleted).to.be.false;
    });

    it('should parse ofAge without active', () => {
      const reqTrue = { query: { ofAge: 'true' } } as any as RequestWithToken;
      const reqFalse = { query: { ofAge: 'false' } } as any as RequestWithToken;

      expect(parseGetUsersFilters(reqTrue).ofAge).to.be.true;
      expect(parseGetUsersFilters(reqTrue).active).to.be.undefined;
      expect(parseGetUsersFilters(reqFalse).ofAge).to.be.false;
      expect(parseGetUsersFilters(reqFalse).active).to.be.undefined;
    });

    it('should parse deleted without active', () => {
      const reqTrue = { query: { deleted: 'true' } } as any as RequestWithToken;
      const reqFalse = { query: { deleted: 'false' } } as any as RequestWithToken;

      expect(parseGetUsersFilters(reqTrue).deleted).to.be.true;
      expect(parseGetUsersFilters(reqTrue).active).to.be.undefined;
      expect(parseGetUsersFilters(reqFalse).deleted).to.be.false;
      expect(parseGetUsersFilters(reqFalse).active).to.be.undefined;
    });

    it('should ignore empty string boolean query parameters', () => {
      const req = {
        query: {
          active: '',
          ofAge: '',
          deleted: '',
        },
      } as any as RequestWithToken;

      const filters = parseGetUsersFilters(req);

      expect(filters.active).to.be.undefined;
      expect(filters.ofAge).to.be.undefined;
      expect(filters.deleted).to.be.false;
    });
  });

  describe('parseGetFinancialMutationsFilters', () => {
    it('should parse date filters correctly', () => {
      const req = {
        query: {
          fromDate: '2024-01-01',
          tillDate: '2024-12-31',
        },
      } as any as RequestWithToken;

      const filters = parseGetFinancialMutationsFilters(req);

      expect(filters.fromDate).to.not.be.undefined;
      expect(filters.tillDate).to.not.be.undefined;
    });

    it('should handle missing date parameters', () => {
      const req = {
        query: {},
      } as any as RequestWithToken;

      const filters = parseGetFinancialMutationsFilters(req);

      expect(filters.fromDate).to.be.undefined;
      expect(filters.tillDate).to.be.undefined;
      expect(filters.kind).to.be.undefined;
    });

    it('should parse a single kind', () => {
      const req = { query: { kind: 'transaction' } } as any as RequestWithToken;
      expect(parseGetFinancialMutationsFilters(req).kind).to.deep.equal(['transaction']);
    });

    it('should parse repeated kinds and drop duplicates', () => {
      const req = { query: { kind: ['fine', 'transaction', 'fine'] } } as any as RequestWithToken;
      expect(parseGetFinancialMutationsFilters(req).kind).to.deep.equal(['fine', 'transaction']);
    });

    it('should throw on an unknown kind', () => {
      const req = { query: { kind: ['transaction', 'purchase'] } } as any as RequestWithToken;
      expect(() => parseGetFinancialMutationsFilters(req)).to.throw("Invalid kind 'purchase'");
    });

    it('should throw on an empty kind', () => {
      const req = { query: { kind: '' } } as any as RequestWithToken;
      expect(() => parseGetFinancialMutationsFilters(req)).to.throw('Invalid kind');
    });
  });

  describe('asUserResponse', () => {
    it('should return undefined for null user', () => {
      const result = UserService.asUserResponse(null);
      expect(result).to.be.undefined;
    });

    it('should convert user to response without timestamps', () => {
      const user = Object.assign(new User(), {
        id: 1,
        firstName: 'John',
        lastName: 'Doe',
        nickname: 'Johnny',
        active: true,
        deleted: false,
        type: UserType.MEMBER,
        email: 'john@example.com',
        tosRequired: true,
        extensiveDataProcessing: true,
        ofAge: true,
        canGoIntoDebt: false,
      });

      const result = UserService.asUserResponse(user);

      expect(result.id).to.equal(1);
      expect(result.firstName).to.equal('John');
      expect(result.lastName).to.equal('Doe');
      expect(result.nickname).to.equal('Johnny');
      expect(result.createdAt).to.be.undefined;
      expect(result.updatedAt).to.be.undefined;
      expect(result.email).to.equal('john@example.com');
    });

    it('should include email for LOCAL_USER type', () => {
      const user = Object.assign(new User(), {
        id: 1,
        firstName: 'John',
        lastName: 'Doe',
        type: UserType.LOCAL_USER,
        email: 'john@example.com',
      });

      const result = UserService.asUserResponse(user);

      expect(result.email).to.equal('john@example.com');
    });

    it('should include timestamps when requested', () => {
      const user = Object.assign(new User(), {
        id: 1,
        firstName: 'John',
        createdAt: new Date('2024-01-01'),
        updatedAt: new Date('2024-01-02'),
      });

      const result = UserService.asUserResponse(user, true);

      expect(result.createdAt).to.not.be.undefined;
      expect(result.updatedAt).to.not.be.undefined;
    });

    it('should include memberId when memberUser exists', () => {
      const memberUser = Object.assign(new MemberUser(), {
        memberId: 12345,
      });
      const user = Object.assign(new User(), {
        id: 1,
        firstName: 'John',
        type: UserType.MEMBER,
        memberUser,
      });

      const result = UserService.asUserResponse(user);

      expect(result.memberId).to.equal(12345);
    });

    it('should include expiryDate as ISO string when set', () => {
      const expiryDate = new Date('2027-01-01T00:00:00.000Z');
      const user = Object.assign(new User(), {
        id: 1,
        firstName: 'John',
        type: UserType.LOCAL_USER,
        expiryDate,
      });

      const result = UserService.asUserResponse(user);

      expect(result.expiryDate).to.equal(expiryDate.toISOString());
    });

    it('should return null for expiryDate when not set', () => {
      const user = Object.assign(new User(), {
        id: 1,
        firstName: 'John',
        type: UserType.MEMBER,
        expiryDate: null,
      });

      const result = UserService.asUserResponse(user);

      expect(result.expiryDate).to.be.null;
    });
  });

  describe('getRelations', () => {
    it('should return relations with default base', () => {
      const relations = UserService.getRelations();
      expect(relations).to.have.property('user');
      expect(relations.user).to.have.property('memberUser');
    });

    it('should return relations with custom base', () => {
      const relations = UserService.getRelations({ base: 'customBase' });
      expect(relations).to.have.property('customBase');
    });

    it('should return direct relations when base is empty string', () => {
      const relations = UserService.getRelations({ base: '' });
      expect(relations).to.have.property('memberUser');
      expect(relations).to.not.have.property('user');
    });

    it('should include pointOfSale when pos is true', () => {
      const relations = UserService.getRelations({ pos: true });
      expect(relations.user).to.have.property('pointOfSale');
    });
  });

  describe('getOptions', () => {
    it('should match email case-insensitively and ignore surrounding whitespace', async () => {
      const user = await User.findOne({ where: { deleted: false, type: UserType.LOCAL_USER } });
      expect(user?.email).to.be.a('string');

      const found = await User.findOne(UserService.getOptions({ email: ` ${user.email.toUpperCase()} ` }));
      expect(found?.id).to.equal(user.id);
    });
    it('should filter on a list of user types', async () => {
      const users = await User.find(UserService.getOptions({ type: LocalUserTypes }));
      expect(users).to.not.be.empty;
      expect(users.every((u) => LocalUserTypes.includes(u.type))).to.be.true;
    });
  });

  describe('getUsers', () => {
    it('should return users and count as tuple', async () => {
      const [records, count] = await new UserService().getUsers({}, { take: 10, skip: 0 });

      expect(records).to.be.an('array');
      expect(count).to.be.a('number');
      expect(records.length).to.be.greaterThan(0);
    });

    it('should filter by active status', async () => {
      const [records] = await new UserService().getUsers({ active: true }, { take: 100 });

      records.forEach((user) => {
        expect(user.active).to.be.true;
      });
    });

    it('should filter by user type', async () => {
      const [records] = await new UserService().getUsers({ type: UserType.MEMBER }, { take: 100 });

      records.forEach((user) => {
        expect(user.type).to.equal(UserType.MEMBER);
      });
    });

    it('should filter by id', async () => {
      const userId = ctx.users[0].id;
      const [records] = await new UserService().getUsers({ id: userId }, { take: 100 });

      expect(records.length).to.equal(1);
      expect(records[0].id).to.equal(userId);
    });

    it('should filter by multiple ids', async () => {
      const userIds = [ctx.users[0].id, ctx.users[1].id];
      const [records] = await new UserService().getUsers({ id: userIds }, { take: 100 });

      expect(records.length).to.equal(2);
      expect(records.map((u) => u.id)).to.include.members(userIds);
    });

    it('should filter by organId', async () => {
      if (ctx.organs.length > 0) {
        const organId = ctx.organs[0].id;
        const [records] = await new UserService().getUsers({ organId }, { take: 100 });

        expect(records.length).to.be.greaterThan(0);
      }
    });

    it('should filter by assignedRoleIds', async () => {
      const user = ctx.users[0];
      await AssignedRole.save({ userId: user.id, roleId: ctx.roles[0].id });

      const [records] = await new UserService().getUsers({ assignedRoleIds: [ctx.roles[0].id] }, { take: 100 });

      expect(records.some((u) => u.id === user.id)).to.be.true;
    });

    it('should search by name', async () => {
      const user = ctx.users[0];
      const [records] = await new UserService().getUsers({ search: user.firstName }, { take: 100 });

      expect(records.some((u) => u.id === user.id)).to.be.true;
    });

    it('should search by email for local users', async () => {
      const localUser = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      if (localUser && localUser.email) {
        const [records] = await new UserService().getUsers({ search: localUser.email }, { take: 100 });

        expect(records.some((u) => u.id === localUser.id)).to.be.true;
      }
    });

    it('should exclude deleted users by default', async () => {
      const user = ctx.users[0];
      user.deleted = true;
      await user.save();

      const [records] = await new UserService().getUsers({}, { take: 100 });

      expect(records.some((u) => u.id === user.id)).to.be.false;

      user.deleted = false;
      await user.save();
    });

    it('should include deleted users when allowDeleted is true', async () => {
      const user = ctx.users[0];
      user.deleted = true;
      await user.save();

      const [records] = await new UserService().getUsers({ allowDeleted: true }, { take: 100 });

      expect(records.some((u) => u.id === user.id)).to.be.true;

      user.deleted = false;
      await user.save();
    });

    it('should return deleted users when searching with deleted=true', async () => {
      const user = ctx.users[0];
      user.deleted = true;
      await user.save();
      try {
        const [records] = await new UserService().getUsers(
          { deleted: true, search: user.firstName },
          { take: 100 },
        );

        expect(records.some((u) => u.id === user.id)).to.be.true;
        expect(records.every((u) => u.deleted)).to.be.true;
      } finally {
        user.deleted = false;
        await user.save();
      }
    });

    it('should exclude POINT_OF_SALE users by default', async () => {
      const [records] = await new UserService().getUsers({}, { take: 100 });

      records.forEach((user) => {
        expect(user.type).to.not.equal(UserType.POINT_OF_SALE);
      });
    });

    it('should handle empty search results', async () => {
      const [records] = await new UserService().getUsers({ search: 'nonexistentuser12345' }, { take: 100 });

      expect(records.length).to.equal(0);
    });

    it('should search with multiple terms', async () => {
      const user = ctx.users[0];
      const [records] = await new UserService().getUsers({ search: `${user.firstName} ${user.lastName}` }, { take: 100 });

      expect(records.some((u) => u.id === user.id)).to.be.true;
    });

    it('should search by nickname', async () => {
      const user = ctx.users.find((u) => u.nickname);
      if (user && user.nickname) {
        const [records] = await new UserService().getUsers({ search: user.nickname }, { take: 100 });

        expect(records.some((u) => u.id === user.id)).to.be.true;
      }
    });

    it('should filter by pointOfSaleId', async () => {
      if (ctx.pointsOfSale.length > 0) {
        const pos = ctx.pointsOfSale[0];
        const [records] = await new UserService().getUsers({ pointOfSaleId: pos.id }, { take: 100 });

        expect(records.length).to.be.greaterThan(0);
        expect(records.some((u) => u.id === pos.user.id)).to.be.true;
      }
    });

    it('should include POINT_OF_SALE users when type filter is set', async () => {
      const [records] = await new UserService().getUsers({ type: UserType.POINT_OF_SALE }, { take: 100 });

      expect(records.length).to.be.greaterThan(0);
      records.forEach((user) => {
        expect(user.type).to.equal(UserType.POINT_OF_SALE);
      });
    });

    it('should handle search with id filter intersection', async () => {
      const user = ctx.users[0];
      const [records] = await new UserService().getUsers({
        id: [user.id, 999999],
        search: user.firstName,
      }, { take: 100 });

      expect(records.some((u) => u.id === user.id)).to.be.true;
      expect(records.some((u) => u.id === 999999)).to.be.false;
    });

    it('should handle search with id filter that results in empty intersection', async () => {
      const [records] = await new UserService().getUsers({
        id: [999999],
        search: ctx.users[0].firstName,
      }, { take: 100 });

      expect(records.length).to.equal(0);
    });

    describe('search by GEWIS member ID', () => {
      let memberA: User;
      let memberB: User;
      let memberNonPrefix: User;
      let localNoMemberId: User;

      beforeAll(async () => {
        memberA = await User.save(Object.assign(new User(), {
          firstName: 'MemberIdAlpha',
          lastName: 'TestOne',
          email: 'alpha.memberid@example.test',
          type: UserType.MEMBER,
          active: true,
          deleted: false,
        }));
        await MemberUser.save(Object.assign(new MemberUser(), {
          userId: memberA.id,
          user: memberA,
          memberId: 4201,
        }));

        memberB = await User.save(Object.assign(new User(), {
          firstName: 'MemberIdBeta',
          lastName: 'TestTwo',
          email: 'beta.memberid@example.test',
          type: UserType.MEMBER,
          active: true,
          deleted: false,
        }));
        await MemberUser.save(Object.assign(new MemberUser(), {
          userId: memberB.id,
          user: memberB,
          memberId: 4209,
        }));

        memberNonPrefix = await User.save(Object.assign(new User(), {
          firstName: 'MemberIdGamma',
          lastName: 'TestThree',
          email: 'gamma.memberid@example.test',
          type: UserType.MEMBER,
          active: true,
          deleted: false,
        }));
        await MemberUser.save(Object.assign(new MemberUser(), {
          userId: memberNonPrefix.id,
          user: memberNonPrefix,
          memberId: 14201,
        }));

        localNoMemberId = await User.save(Object.assign(new User(), {
          firstName: 'LocalNoMember',
          lastName: 'TestFour',
          email: 'local.nomemberid@example.test',
          type: UserType.LOCAL_USER,
          active: true,
          deleted: false,
        }));
      });

      afterAll(async () => {
        await MemberUser.delete([memberA.id, memberB.id, memberNonPrefix.id]);
        await User.delete([memberA.id, memberB.id, memberNonPrefix.id, localNoMemberId.id]);
      });

      it('should find a member by exact numeric GEWIS ID', async () => {
        const [records] = await new UserService().getUsers({ search: '4201' }, { take: 100 });
        const ids = records.map((u) => u.id);

        expect(ids).to.include(memberA.id);
        expect(ids).to.not.include(memberB.id);
        expect(ids).to.not.include(memberNonPrefix.id);
        expect(ids).to.not.include(localNoMemberId.id);
      });

      it('should find a member by lowercase and uppercase m-number', async () => {
        const [lowerRecords] = await new UserService().getUsers({ search: 'm4201' }, { take: 100 });
        const lowerIds = lowerRecords.map((u) => u.id);
        expect(lowerIds).to.include(memberA.id);
        expect(lowerIds).to.not.include(memberB.id);
        expect(lowerIds).to.not.include(memberNonPrefix.id);
        expect(lowerIds).to.not.include(localNoMemberId.id);

        const [upperRecords] = await new UserService().getUsers({ search: 'M4201' }, { take: 100 });
        const upperIds = upperRecords.map((u) => u.id);
        expect(upperIds).to.include(memberA.id);
        expect(upperIds).to.not.include(memberB.id);
        expect(upperIds).to.not.include(memberNonPrefix.id);
        expect(upperIds).to.not.include(localNoMemberId.id);
      });

      it('should find members by numeric or m-prefixed GEWIS ID prefix and exclude non-matches', async () => {
        const [numericPrefix] = await new UserService().getUsers({ search: '420' }, { take: 100 });
        const numericIds = numericPrefix.map((u) => u.id);
        expect(numericIds).to.include(memberA.id);
        expect(numericIds).to.include(memberB.id);
        expect(numericIds).to.not.include(memberNonPrefix.id);
        expect(numericIds).to.not.include(localNoMemberId.id);

        const [mPrefix] = await new UserService().getUsers({ search: 'm42' }, { take: 100 });
        const mPrefixIds = mPrefix.map((u) => u.id);
        expect(mPrefixIds).to.include(memberA.id);
        expect(mPrefixIds).to.include(memberB.id);
        expect(mPrefixIds).to.not.include(memberNonPrefix.id);
        expect(mPrefixIds).to.not.include(localNoMemberId.id);
      });

      it('should trim surrounding whitespace when matching member ID', async () => {
        const [records] = await new UserService().getUsers({ search: '  m4201  ' }, { take: 100 });
        expect(records.map((u) => u.id)).to.include(memberA.id);
      });

      it('should not match member ID for non-m-number alphanumeric queries', async () => {
        const [records] = await new UserService().getUsers({ search: 'm4201x' }, { take: 100 });
        expect(records.map((u) => u.id)).to.not.include(memberA.id);
      });
    });
  });

  describe('getSingleUser', () => {
    it('should return user by id', async () => {
      const user = ctx.users[0];
      const result = await new UserService().getSingleUser(user.id);

      expect(result).to.not.be.undefined;
      expect(result.id).to.equal(user.id);
    });

    it('should return undefined for non-existent user', async () => {
      const result = await new UserService().getSingleUser(999999);

      expect(result).to.be.undefined;
    });

    it('should exclude soft-deleted users by default and include them when allowDeleted is true', async () => {
      const deletedUser = await User.save(Object.assign(new User(), {
        firstName: 'Deleted',
        lastName: 'SingleUser',
        type: UserType.MEMBER,
        deleted: true,
        active: false,
        canGoIntoDebt: false,
      } as User));

      try {
        const defaultResult = await new UserService().getSingleUser(deletedUser.id);
        expect(defaultResult).to.be.undefined;

        const allowedResult = await new UserService().getSingleUser(deletedUser.id, { allowDeleted: true });
        expect(allowedResult).to.not.be.undefined;
        expect(allowedResult.id).to.equal(deletedUser.id);
        expect(allowedResult.deleted).to.be.true;
      } finally {
        await User.delete(deletedUser.id);
      }
    });
  });

  describe('createUser', () => {
    it('should send WelcomeWithReset for local user types', async () => {
      const localType = LocalUserTypes[0];
      const result = await new UserService().createUser({
        type: localType,
        email: 'test@local.com',
        firstName: 'Test',
        lastName: 'User',
        canGoIntoDebt: false,
        ofAge: true,
      }, ctx.users[0]);

      expect(result).to.not.be.undefined;
      await new TaskRunner().runOne();
      expect(sendStub.calledOnce).to.be.true;

      const [user, message] = sendStub.getCall(0).args;
      expect(user.email).to.equal('test@local.com');
      expect(message).to.be.instanceOf(WelcomeWithReset);
      expect(createResetTokenStub.calledOnce).to.be.true;
    });

    it('should send WelcomeToSudosos for non-local user types', async () => {
      const result = await new UserService().createUser({
        type: UserType.MEMBER,
        email: 'test@nonlocal.com',
        firstName: 'Test',
        lastName: 'User',
        canGoIntoDebt: false,
        ofAge: true,
      }, ctx.users[0]);

      expect(result).to.not.be.undefined;
      await new TaskRunner().runOne();
      expect(sendStub.calledOnce).to.be.true;

      const [user, message] = sendStub.getCall(0).args;
      expect(user.email).to.equal('test@nonlocal.com');
      expect(message).to.be.instanceOf(WelcomeToSudosos);
      expect(createResetTokenStub.called).to.be.false;
    });

    it('should set tosRequired for TOS required types', async () => {
      const result = await new UserService().createUser({
        type: UserType.MEMBER,
        email: 'test@member.com',
        firstName: 'Test',
        lastName: 'User',
        canGoIntoDebt: false,
        ofAge: true,
      }, ctx.users[0]);

      const user = await User.findOne({ where: { id: result.id } });
      expect(user.tosRequired).to.equal(true);
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.NOT_ACCEPTED);
    });

    it('should not set tosRequired for non-TOS required types', async () => {
      const result = await new UserService().createUser({
        type: UserType.ORGAN,
        email: '',
        firstName: 'Test',
        lastName: 'User',
        canGoIntoDebt: false,
        ofAge: true,
      }, ctx.users[0]);

      const user = await User.findOne({ where: { id: result.id } });
      expect(user.tosRequired).to.equal(false);
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.NOT_REQUIRED);
    });

    it('should set empty lastName to empty string', async () => {
      const result = await new UserService().createUser({
        type: UserType.MEMBER,
        email: '',
        firstName: 'Test',
        canGoIntoDebt: false,
        ofAge: true,
      }, ctx.users[0]);

      const user = await User.findOne({ where: { id: result.id } });
      expect(user.lastName).to.equal('');
    });

    it('should set expiryDate to ~18 months from now for local user types', async () => {
      for (const type of LocalUserTypes) {
        const before = new Date();
        const result = await new UserService().createUser({
          type,
          email: `test-${type}@local.com`,
          firstName: 'Test',
          lastName: 'User',
          canGoIntoDebt: false,
          ofAge: true,
        }, ctx.users[0]);

        const user = await User.findOne({ where: { id: result.id } });
        expect(user.expiryDate).to.not.be.null;

        const expectedExpiry = new Date(before);
        expectedExpiry.setMonth(expectedExpiry.getMonth() + 18);

        // Allow a few seconds of drift for test execution time.
        const drift = Math.abs(user.expiryDate.getTime() - expectedExpiry.getTime());
        expect(drift).to.be.lessThan(5000);
      }
    });

    it('should not set expiryDate for non-local user types', async () => {
      const result = await new UserService().createUser({
        type: UserType.MEMBER,
        email: 'test@member.com',
        firstName: 'Test',
        lastName: 'User',
        canGoIntoDebt: false,
        ofAge: true,
      }, ctx.users[0]);

      const user = await User.findOne({ where: { id: result.id } });
      expect(user.expiryDate).to.be.null;
    });

    it('should record the creation in the audit log', async () => {
      const actor = ctx.users[0];
      const request: CreateUserRequest = {
        type: UserType.LOCAL_USER,
        email: 'audit-create@local.com',
        firstName: 'Audit',
        lastName: 'Create',
        canGoIntoDebt: false,
        ofAge: true,
      };
      const result = await new UserService().createUser(request, actor);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_CREATE,
          entityType: AuditEntityType.USER,
          entityId: String(result.id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(actor.id);
      expect(entry.changes).to.deep.equal({ type: UserType[UserType.LOCAL_USER] });
      expect(JSON.stringify(entry)).to.not.include('reset-token');
    });
  });

  describe('closeUser', () => {
    it('should close user account without deleting', async () => {
      const user = ctx.users[0];
      user.active = true;
      user.canGoIntoDebt = true;
      await user.save();

      const getBalanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
        .resolves({ amount: { amount: 0, currency: 'EUR', precision: 2 } } as any);

      const result = await new UserService().closeUser(user.id, ctx.users[0], false);

      expect(result).to.not.be.undefined;
      expect(result.deleted).to.be.false;
      expect(result.active).to.be.false;
      expect(getBalanceStub.called).to.be.false;

      const updatedUser = await User.findOne({ where: { id: user.id } });
      expect(updatedUser.active).to.be.false;
      expect(updatedUser.canGoIntoDebt).to.be.false;

      getBalanceStub.restore();
    });

    it('should delete user with zero balance', async () => {
      const user = ctx.users[0];
      user.active = true;
      await user.save();

      const getBalanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
        .resolves({ amount: { amount: 0, currency: 'EUR', precision: 2 } } as any);

      const result = await new UserService().closeUser(user.id, ctx.users[0], true);

      expect(result).to.not.be.undefined;
      expect(result.deleted).to.be.true;
      expect(result.active).to.be.false;

      getBalanceStub.restore();
    });

    it('should keep the NFC card when only deactivating the user', async () => {
      const user = await User.save({
        firstName: 'Nfc', lastName: 'Closure', type: UserType.MEMBER, active: true,
      } as User);
      await NfcAuthenticator.save({ userId: user.id, nfcCode: 'deactivatedUserNfc' });

      await new UserService().closeUser(user.id, ctx.users[0], false);

      expect(await NfcAuthenticator.existsBy({ userId: user.id })).to.be.true;
    });

    it('should throw error when deleting user with non-zero balance', async () => {
      const user = ctx.users[0];
      user.active = true;
      await user.save();

      const getBalanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
        .resolves({ amount: { amount: 100, currency: 'EUR', precision: 2 } } as any);

      try {
        await new UserService().closeUser(user.id, ctx.users[0], true);
        expect.fail('Should have thrown error');
      } catch (error) {
        expect(error.message).to.include('non-zero balance');
      }

      getBalanceStub.restore();
    });

    it('should return undefined for non-existent user', async () => {
      const result = await new UserService().closeUser(999999, ctx.users[0]);
      expect(result).to.be.undefined;
    });

    describe('with payout requests', () => {
      const { CREATED, APPROVED, DENIED, CANCELLED } = PayoutRequestState;

      const createMember = () => User.save({
        firstName: 'Payout', lastName: 'Closure', type: UserType.MEMBER, active: true,
      } as User);
      const load = (id: number) => new PayoutRequestService().getSinglePayoutRequest(id);
      const statesOf = async (id: number) => (await load(id)).payoutRequestStatus.map((s) => s.state);

      it('should cancel only the open payout requests of the deleted user', async () => {
        const actor = ctx.users[0];
        const user = await createMember();
        const seeder = new PayoutRequestSeeder();
        const open = [await seeder.init(user), await seeder.init(user)];
        const denied = await seeder.init(user);
        await new PayoutRequestService().updateStatus(denied.id, DENIED, actor);
        const ofOther = await seeder.init(await createMember());

        const result = await new UserService().closeUser(user.id, actor, true);

        expect(result.deleted).to.be.true;
        for (const { id } of open) {
          const cancelled = (await load(id)).payoutRequestStatus.find((s) => s.state === CANCELLED);
          expect(cancelled.changedBy.id).to.equal(actor.id);
          const entry = await AuditLogEntry.findOneOrFail({
            where: { action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS, entityId: String(id) },
          });
          expect(entry.actor.id).to.equal(actor.id);
          expect(entry.changes).to.deep.include({ state: { before: CREATED, after: CANCELLED } });
        }

        // Only a user without a balance is deleted, and a late deposit no longer counts.
        await Transfer.save({
          toId: user.id, amountInclVat: DineroTransformer.Instance.from(700), description: 'Late deposit',
        } as Transfer);
        for (const { id } of open) expect((await load(id)).amount.getAmount()).to.equal(0);
        expect(await statesOf(denied.id)).to.have.members([CREATED, DENIED]);
        expect(await statesOf(ofOther.id)).to.deep.equal([CREATED]);
      });

      it('should leave an approved payout request alone', async () => {
        const user = await createMember();
        const approved = await new PayoutRequestSeeder().init(user, 1000, ctx.users[0]);
        await Transfer.save({
          toId: user.id, amountInclVat: DineroTransformer.Instance.from(1000), description: 'Top-up',
        } as Transfer);

        await new UserService().closeUser(user.id, ctx.users[0], true);

        expect(await statesOf(approved.id)).to.have.members([CREATED, APPROVED]);
      });

      it('should record the system as actor when a sync deletes the user', async () => {
        const user = await createMember();
        const { id } = await new PayoutRequestSeeder().init(user);

        await new UserService().closeUser(user.id, SystemActor.GEWISDB_SYNC, true);

        const cancelled = (await load(id)).payoutRequestStatus.find((s) => s.state === CANCELLED);
        expect(cancelled.changedBy).to.be.null;
        const entry = await AuditLogEntry.findOneOrFail({
          where: { action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS, entityId: String(id) },
        });
        expect(entry.systemActor).to.equal(SystemActor.GEWISDB_SYNC);
      });

      it('should keep the payout request open when only deactivating the user', async () => {
        const user = await createMember();
        const { id } = await new PayoutRequestSeeder().init(user);

        await new UserService().closeUser(user.id, ctx.users[0], false);

        expect(await statesOf(id)).to.deep.equal([CREATED]);
      });

      it('should keep the payout request open when the balance blocks deletion', async () => {
        const user = await createMember();
        const { id } = await new PayoutRequestSeeder().init(user);
        await Transfer.save({
          toId: user.id, amountInclVat: DineroTransformer.Instance.from(1000), description: 'Top-up',
        } as Transfer);

        await expect(new UserService().closeUser(user.id, ctx.users[0], true))
          .to.be.rejectedWith('non-zero balance');

        expect(await statesOf(id)).to.deep.equal([CREATED]);
      });

      it('should roll the cancellation back when deleting the user fails', async () => {
        const user = await createMember();
        const { id } = await new PayoutRequestSeeder().init(user);
        const log = sinon.stub(AuditService.prototype, 'log').callThrough();
        log.withArgs(sinon.match.any, sinon.match({ action: AuditAction.USER_DELETE })).rejects(new Error('Audit failed'));

        try {
          await expect(new UserService().deleteUser(user.id, ctx.users[0])).to.be.rejectedWith('Audit failed');
        } finally {
          log.restore();
        }

        expect(await statesOf(id)).to.deep.equal([CREATED]);
        expect((await User.findOneByOrFail({ id: user.id })).deleted).to.be.false;
      });
    });

    describe('with Stripe deposits', () => {
      let depositCount = 0;
      let stripe: { paymentIntents: { retrieve: sinon.SinonStub, cancel: sinon.SinonStub } };

      const createUserWithoutBalance = () => User.save({
        firstName: 'Deposit', lastName: 'Closure', type: UserType.MEMBER, active: true,
      } as User);

      const createDeposit = async (to: User, states: StripePaymentIntentState[] = [], credited = false) => {
        depositCount += 1;
        const stripePaymentIntent = await StripePaymentIntent.save({
          stripeId: `pi_closure_${depositCount}`, amount: DineroTransformer.Instance.from(1000),
        });
        for (const state of states) {
          await StripePaymentIntentStatus.save({ stripePaymentIntent, state });
        }
        const transfer = credited ? await Transfer.save({
          toId: to.id, amountInclVat: DineroTransformer.Instance.from(1000), description: stripePaymentIntent.stripeId,
        } as Transfer) : undefined;
        return StripeDeposit.save({ stripePaymentIntent, to, transfer });
      };

      /** Delete the way callers do: resolve deposits at Stripe first, then close without Stripe. */
      const deleteUser = async (id: number) => new UserService().closeUser(
        id, ctx.users[0], true, await new UserService().resolveOpenDeposits(id),
      );

      beforeEach(() => {
        stripe = { paymentIntents: { retrieve: sinon.stub(), cancel: sinon.stub().resolves({ status: 'canceled' }) } };
        sinon.stub(StripeFactory, 'create').returns(stripe as any);
        sinon.stub(BalanceService.prototype, 'getBalance')
          .resolves({ amount: { amount: 0, currency: 'EUR', precision: 2 } } as any);
      });

      it('should cancel an unpaid deposit at Stripe and delete the user', async () => {
        const user = await createUserWithoutBalance();
        const deposit = await createDeposit(user, [StripePaymentIntentState.CREATED]);
        stripe.paymentIntents.retrieve.resolves({ status: 'requires_payment_method' });

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
        expect(stripe.paymentIntents.cancel).to.have.been.calledOnceWith(deposit.stripePaymentIntent.stripeId);
        const intent = await StripePaymentIntent.findOne({ where: { id: deposit.stripePaymentIntent.id } });
        expect(intent.cancelledWithAPI).to.be.true;
      });

      it('should delete the user when Stripe already cancelled the deposit', async () => {
        const user = await createUserWithoutBalance();
        await createDeposit(user);
        stripe.paymentIntents.retrieve.resolves({ status: 'canceled' });

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
        expect(stripe.paymentIntents.cancel).to.not.have.been.called;
      });

      it.each(['processing', 'succeeded', 'requires_capture'])(
        'should refuse to delete the user while a deposit is %s', async (status) => {
          const user = await createUserWithoutBalance();
          const deposit = await createDeposit(user, [StripePaymentIntentState.PROCESSING]);
          stripe.paymentIntents.retrieve.resolves({ status });

          const error = await deleteUser(user.id).catch((e) => e);

          expect(error).to.be.instanceOf(OpenDepositsError);
          expect(error.paymentIntentIds).to.deep.equal([deposit.stripePaymentIntent.id]);
          expect(stripe.paymentIntents.cancel).to.not.have.been.called;
          expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
        },
      );

      it('should refuse to delete the user when the payer starts paying before the cancel', async () => {
        const user = await createUserWithoutBalance();
        const deposit = await createDeposit(user);
        stripe.paymentIntents.retrieve.resolves({ status: 'requires_action' });
        stripe.paymentIntents.cancel.rejects(Object.assign(new Error('unexpected state'), { code: 'payment_intent_unexpected_state' }));

        const error = await deleteUser(user.id).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([deposit.stripePaymentIntent.id]);
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should rethrow other Stripe errors without deleting the user', async () => {
        const user = await createUserWithoutBalance();
        await createDeposit(user);
        stripe.paymentIntents.retrieve.resolves({ status: 'requires_payment_method' });
        stripe.paymentIntents.cancel.rejects(new Error('Stripe is down'));

        await expect(deleteUser(user.id)).to.be.rejectedWith('Stripe is down');
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should also cancel a locally failed deposit because Stripe leaves it payable', async () => {
        const user = await createUserWithoutBalance();
        const deposit = await createDeposit(user, [StripePaymentIntentState.PROCESSING, StripePaymentIntentState.FAILED]);
        stripe.paymentIntents.retrieve.resolves({ status: 'requires_payment_method' });

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
        expect(stripe.paymentIntents.cancel).to.have.been.calledOnceWith(deposit.stripePaymentIntent.stripeId);
      });

      it('should not cancel earlier deposits when another open deposit is already payable', async () => {
        const user = await createUserWithoutBalance();
        const unpaid = await createDeposit(user, [StripePaymentIntentState.CREATED]);
        const paid = await createDeposit(user, [StripePaymentIntentState.SUCCEEDED], false);
        stripe.paymentIntents.retrieve.withArgs(unpaid.stripePaymentIntent.stripeId)
          .resolves({ status: 'requires_payment_method' });
        stripe.paymentIntents.retrieve.withArgs(paid.stripePaymentIntent.stripeId)
          .resolves({ status: 'succeeded' });

        const error = await deleteUser(user.id).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([paid.stripePaymentIntent.id]);
        expect(stripe.paymentIntents.cancel).to.not.have.been.called;
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should succeed when cancel reports the intent was already canceled concurrently', async () => {
        const user = await createUserWithoutBalance();
        await createDeposit(user);
        stripe.paymentIntents.retrieve.resolves({ status: 'requires_action' });
        stripe.paymentIntents.cancel.rejects(Object.assign(new Error('already canceled'), {
          code: 'payment_intent_unexpected_state',
          payment_intent: { status: 'canceled' },
        }));

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
      });

      it('should ignore cancelled and credited deposits without calling Stripe', async () => {
        const user = await createUserWithoutBalance();
        await createDeposit(user, [StripePaymentIntentState.CANCELLED]);
        await createDeposit(user, [StripePaymentIntentState.SUCCEEDED], true);

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
        expect(StripeFactory.create).to.not.have.been.called;
      });

      it('should refuse to delete the user over an unresolved open deposit without calling Stripe', async () => {
        const user = await createUserWithoutBalance();
        const deposit = await createDeposit(user, [StripePaymentIntentState.CREATED]);

        const error = await new UserService().closeUser(user.id, ctx.users[0], true).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([deposit.stripePaymentIntent.id]);
        expect(StripeFactory.create).to.not.have.been.called;
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should refuse to delete the user over a deposit started after resolving', async () => {
        const user = await createUserWithoutBalance();
        await createDeposit(user, [StripePaymentIntentState.CREATED]);
        stripe.paymentIntents.retrieve.resolves({ status: 'requires_payment_method' });
        const resolved = await new UserService().resolveOpenDeposits(user.id);
        // The cancellation is recorded, so the resolved deposit is no longer open either way.
        const later = await createDeposit(user, [StripePaymentIntentState.CREATED]);

        const error = await new UserService().closeUser(user.id, ctx.users[0], true, resolved).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([later.stripePaymentIntent.id]);
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should leave deposits alone when only deactivating the user', async () => {
        const user = await createUserWithoutBalance();
        await createDeposit(user, [StripePaymentIntentState.PROCESSING]);

        const result = await new UserService().closeUser(user.id, ctx.users[0], false);

        expect(result.active).to.be.false;
        expect(result.deleted).to.be.false;
        expect(StripeFactory.create).to.not.have.been.called;
      });
    });

    describe('with Stripe payment-request intents', () => {
      let stripe: StripeClientStubs;

      const createUserWithoutBalance = () => User.save({
        firstName: 'Request', lastName: 'Closure', type: UserType.MEMBER, active: true,
      } as User);

      const createRequestIntent = async (to: User, expiresAt = new Date(Date.now() + 86400000)) => {
        const request = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
          for: to,
          createdBy: ctx.users[0],
          amount: DineroTransformer.Instance.from(1000),
          expiresAt,
        }));
        const intent = await StripePaymentIntent.save({
          stripeId: `pi_request_${request.id}`,
          amount: DineroTransformer.Instance.from(1000),
        } as StripePaymentIntent);
        await PaymentRequestAttempt.save({ paymentRequestUuid: request.id, paymentIntentId: intent.id });
        return intent;
      };

      /** Delete the way callers do: resolve intents at Stripe first, then close without Stripe. */
      const deleteUser = async (id: number) => new UserService().closeUser(
        id, ctx.users[0], true, await new UserService().resolveOpenDeposits(id),
      );

      beforeEach(() => {
        stripe = stubStripeClient();
        stripe.paymentIntentsCancel.resolves({ status: 'canceled' });
        sinon.stub(BalanceService.prototype, 'getBalance')
          .resolves({ amount: { amount: 0, currency: 'EUR', precision: 2 } } as unknown as BalanceResponse);
      });

      it('should cancel an unpaid payment-request intent at Stripe and delete the user', async () => {
        const user = await createUserWithoutBalance();
        const intent = await createRequestIntent(user);
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
        expect(stripe.paymentIntentsCancel).to.have.been.calledOnceWith(intent.stripeId);
        const stored = await StripePaymentIntent.findOne({ where: { id: intent.id } });
        expect(stored.cancelledWithAPI).to.be.true;
      });

      it('should refuse to delete the user while a payment-request intent is processing', async () => {
        const user = await createUserWithoutBalance();
        const intent = await createRequestIntent(user);
        stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });

        const error = await deleteUser(user.id).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([intent.id]);
        expect(stripe.paymentIntentsCancel).to.not.have.been.called;
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should refuse to delete the user over a payment-request intent started after resolving', async () => {
        const user = await createUserWithoutBalance();
        const first = await createRequestIntent(user);
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
        const resolved = await new UserService().resolveOpenDeposits(user.id);
        expect(resolved).to.deep.equal([first.id]);
        const later = await createRequestIntent(user);

        const error = await new UserService().closeUser(user.id, ctx.users[0], true, resolved).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([later.id]);
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should refuse to delete the user over an expired request with an open intent', async () => {
        const user = await createUserWithoutBalance();
        const intent = await createRequestIntent(user, new Date(Date.now() - 1000));

        const error = await new UserService().closeUser(user.id, ctx.users[0], true).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([intent.id]);
        expect(stripe.factory).to.not.have.been.called;
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });

      it('should leave payment-request intents alone when only deactivating the user', async () => {
        const user = await createUserWithoutBalance();
        const intent = await createRequestIntent(user);

        const result = await new UserService().closeUser(user.id, ctx.users[0], false);

        expect(result.active).to.be.false;
        expect(result.deleted).to.be.false;
        expect(stripe.factory).to.not.have.been.called;
        const stored = await StripePaymentIntent.findOne({ where: { id: intent.id } });
        expect(stored.cancelledWithAPI).to.be.false;
      });

      it('should cancel a deposit and payment-request intent sharing the same intent id once', async () => {
        const user = await createUserWithoutBalance();
        const intent = await createRequestIntent(user);
        await StripeDeposit.save({ stripePaymentIntent: intent, to: user } as StripeDeposit);
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });

        const result = await deleteUser(user.id);

        expect(result.deleted).to.be.true;
        expect(stripe.paymentIntentsRetrieve).to.have.been.calledOnce;
        expect(stripe.paymentIntentsCancel).to.have.been.calledOnceWith(intent.stripeId);
      });
    });
  });

  describe('deleteUser', () => {
    it('should close the user and record the deletion', async () => {
      const actor = ctx.users[0];
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Audit',
        lastName: 'Delete',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User));
      try {
        await new UserService().deleteUser(target.id, actor);

        const closed = await User.findOne({ where: { id: target.id } });
        expect(closed.deleted).to.be.true;
        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_DELETE,
            entityType: AuditEntityType.USER,
            entityId: String(target.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(actor.id);
        expect(entry.changes).to.deep.equal({ type: UserType[UserType.MEMBER] });
      } finally {
        await User.delete(target.id);
      }
    });

    it('should reject before cancelling open payment-link intents when the user has a non-zero balance', async () => {
      const actor = ctx.users[0];
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Indebted',
        lastName: 'Delete',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User));
      const stripe = stubStripeClient();
      const balanceStub = sinon.stub(BalanceService.prototype, 'getBalance')
        .resolves({ amount: { amount: -1000, currency: 'EUR', precision: 2 } } as unknown as BalanceResponse);
      let requestId: string | undefined;
      let intentId: number | undefined;
      try {
        const request = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
          for: target,
          createdBy: actor,
          amount: DineroTransformer.Instance.from(1000),
          expiresAt: new Date(Date.now() + 86400000),
        }));
        requestId = request.id;
        const intent = await StripePaymentIntent.save({
          stripeId: `pi_indebted_delete_${request.id}`,
          amount: DineroTransformer.Instance.from(1000),
        } as StripePaymentIntent);
        intentId = intent.id;
        await PaymentRequestAttempt.save({ paymentRequestUuid: request.id, paymentIntentId: intent.id });

        await expect(new UserService().deleteUser(target.id, actor))
          .to.eventually.be.rejectedWith(ConflictError, 'Cannot delete user with non-zero balance.');

        expect(stripe.factory).to.not.have.been.called;
        expect(stripe.paymentIntentsCancel).to.not.have.been.called;
        const storedIntent = await StripePaymentIntent.findOne({ where: { id: intent.id } });
        expect(storedIntent.cancelledWithAPI).to.be.false;
        const storedUser = await User.findOne({ where: { id: target.id } });
        expect(storedUser.deleted).to.be.false;
      } finally {
        balanceStub.restore();
        if (requestId) {
          await PaymentRequestAttempt.delete({ paymentRequestUuid: requestId });
          await PaymentRequest.delete({ id: requestId });
        }
        if (intentId !== undefined) await StripePaymentIntent.delete({ id: intentId });
        await User.delete(target.id);
      }
    });

    it('should reject and skip the audit entry if the user is deleted while deposits are resolved', async () => {
      const actor = ctx.users[0];
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Race',
        lastName: 'Delete',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User));
      const service = new UserService();
      const resolveStub = sinon.stub(service, 'resolveOpenDeposits').callsFake(async () => {
        await User.update(target.id, { deleted: true });
        return [];
      });
      try {
        await expect(service.deleteUser(target.id, actor)).to.eventually.be.rejectedWith(NotFoundError);
        const count = await AuditLogEntry.count({
          where: {
            action: AuditAction.USER_DELETE,
            entityType: AuditEntityType.USER,
            entityId: String(target.id),
          },
        });
        expect(count).to.equal(0);
      } finally {
        resolveStub.restore();
        await User.delete(target.id);
      }
    });
  });

  describe('reopenUser', () => {
    const createDeletedMember = () => User.save(Object.assign(new User(), {
      firstName: 'Reopen',
      lastName: 'Me',
      type: UserType.MEMBER,
      deleted: true,
      active: false,
      tosRequired: false,
    } as User));

    it('should reopen and record the account once when two requests arrive together', async () => {
      const target = await createDeletedMember();
      try {
        const results = await Promise.allSettled([
          new UserService().reopenUser(target.id, ctx.users[0]),
          new UserService().reopenUser(target.id, ctx.users[0]),
        ]);

        const refused = results.filter((r) => r.status === 'rejected');
        expect(refused).to.have.length(1);
        expect(refused[0].reason).to.be.instanceOf(InvalidStateTransitionError);
        expect((await User.findOneByOrFail({ id: target.id })).deleted).to.be.false;
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.USER_REOPEN, entityType: AuditEntityType.USER, entityId: String(target.id) },
        })).to.equal(1);
      } finally {
        await User.delete(target.id);
      }
    });

    it('should cancel only the payment links of the user that could still be paid', async () => {
      const target = await createDeletedMember();
      const day = 86400000;
      const createLink = (to: User, fields: Partial<PaymentRequest> = {}) => PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: to,
        createdBy: ctx.users[0],
        amount: DineroTransformer.Instance.from(1000),
        expiresAt: new Date(Date.now() + day),
        ...fields,
      }));
      const pending = await createLink(target);
      // Cancelled at Stripe when the account closed, but its webhook has not arrived.
      const withIntent = await createLink(target);
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_reopen_${withIntent.id}`, amount: DineroTransformer.Instance.from(1000),
      } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: withIntent.id, paymentIntentId: intent.id });
      const paid = await createLink(target, { paidAt: new Date() });
      const expired = await createLink(target, { expiresAt: new Date(Date.now() - day) });
      const ofSomeoneElse = await createLink(ctx.users[1]);

      await new UserService().reopenUser(target.id, ctx.users[0]);

      const statusOf = async ({ id }: PaymentRequest) => (await PaymentRequest.findOneByOrFail({ id })).status;
      expect(await statusOf(pending)).to.equal(PaymentRequestStatus.CANCELLED);
      expect(await statusOf(withIntent)).to.equal(PaymentRequestStatus.CANCELLED);
      expect(await statusOf(paid)).to.equal(PaymentRequestStatus.PAID);
      expect(await statusOf(expired)).to.equal(PaymentRequestStatus.EXPIRED);
      expect(await statusOf(ofSomeoneElse)).to.equal(PaymentRequestStatus.PENDING);
      const entries = await AuditLogEntry.find({
        where: { action: AuditAction.PAYMENT_REQUEST_CANCEL, entityType: AuditEntityType.PAYMENT_REQUEST },
        relations: { actor: true },
      });
      const cancelled = entries.filter(({ entityId }) => [pending, withIntent, paid, expired].some(({ id }) => id === entityId));
      expect(cancelled.map(({ entityId }) => entityId)).to.have.members([pending.id, withIntent.id]);
      expect(cancelled.every(({ actor }) => actor.id === ctx.users[0].id)).to.be.true;
    });

    it('should clear canGoIntoDebt even when the closed account still had it set', async () => {
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Legacy',
        lastName: 'Debt',
        type: UserType.MEMBER,
        deleted: true,
        active: false,
        canGoIntoDebt: true,
        tosRequired: false,
      } as User));
      try {
        const reopened = await new UserService().reopenUser(target.id, ctx.users[0]);
        expect(reopened.canGoIntoDebt).to.be.false;
        expect((await User.findOneByOrFail({ id: target.id })).canGoIntoDebt).to.be.false;
      } finally {
        await User.delete(target.id);
      }
    });

    it('should skip a payment link that expires between listing and locking', async () => {
      const target = await createDeletedMember();
      const day = 86400000;
      const expired = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: target,
        createdBy: ctx.users[0],
        amount: DineroTransformer.Instance.from(1000),
        expiresAt: new Date(Date.now() - day),
      }));
      const stillPending = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: target,
        createdBy: ctx.users[0],
        amount: DineroTransformer.Instance.from(1000),
        expiresAt: new Date(Date.now() + day),
      }));

      // The listing still saw the first link as pending; the locking read finds it expired.
      sinon.stub(PaymentRequestService.prototype, 'getPaymentRequests').resolves([[expired, stillPending], 2]);

      const reopened = await new UserService().reopenUser(target.id, ctx.users[0]);
      expect(reopened.deleted).to.be.false;
      expect((await PaymentRequest.findOneByOrFail({ id: stillPending.id })).status).to.equal(PaymentRequestStatus.CANCELLED);
      expect((await PaymentRequest.findOneByOrFail({ id: expired.id })).cancelledAt).to.be.null;
      const cancelEntries = (id: string) => AuditLogEntry.countBy({
        action: AuditAction.PAYMENT_REQUEST_CANCEL, entityType: AuditEntityType.PAYMENT_REQUEST, entityId: id,
      });
      expect(await cancelEntries(expired.id)).to.equal(0);
      expect(await cancelEntries(stillPending.id)).to.equal(1);
    });

    it('should keep the account closed when the audit entry cannot be saved', async () => {
      const target = await createDeletedMember();
      sinon.stub(AuditService.prototype, 'log').rejects(new Error('Audit failed'));
      try {
        await expect(new UserService().reopenUser(target.id, ctx.users[0])).to.be.rejectedWith('Audit failed');
        expect((await User.findOneByOrFail({ id: target.id })).deleted).to.be.true;
      } finally {
        await User.delete(target.id);
      }
    });
  });

  describe('patchUser', () => {
    it('should record an update with the caller as actor and skip unchanged updates', async () => {
      const actor = ctx.users[0];
      const user = await User.save(Object.assign(new User(), {
        firstName: 'Audit',
        lastName: 'Update',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User));
      try {
        await new UserService().patchUser(user.id, { firstName: 'Changed' }, actor);

        const filter = {
          action: AuditAction.USER_UPDATE,
          entityType: AuditEntityType.USER,
          entityId: String(user.id),
        };
        const entries = await AuditLogEntry.find({ where: filter });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(actor.id);
        expect(entries[0].changes).to.deep.equal({
          firstName: { changed: true },
        });

        await new UserService().patchUser(user.id, { firstName: 'Changed' }, actor);
        expect(await AuditLogEntry.count({ where: filter })).to.equal(1);

        await new UserService().patchUser(user.id, {
          lastName: 'Secretname', nickname: 'Secretnick', email: 'secret@example.com', canGoIntoDebt: !user.canGoIntoDebt,
        }, actor);
        const [entry] = await AuditLogEntry.find({ where: filter, order: { id: 'DESC' } });
        expect(entry.changes).to.deep.equal({
          lastName: { changed: true },
          nickname: { changed: true },
          email: { changed: true },
          canGoIntoDebt: { before: user.canGoIntoDebt, after: !user.canGoIntoDebt },
        });
      } finally {
        await User.delete(user.id);
      }
    });

    it('should update user properties', async () => {
      const user = ctx.users[0];
      const updateData = {
        firstName: 'Updated',
        lastName: 'Name',
        nickname: 'UpdatedNick',
        active: true,
      };

      await new UserService().patchUser(user.id, updateData, ctx.users[0]);

      const updatedUser = await User.findOne({ where: { id: user.id } });
      expect(updatedUser).to.deep.include(updateData);
    });

    it('should be a no-op when called with an empty changes object', async () => {
      const user = ctx.users[0];
      await expect(new UserService().patchUser(user.id, {}, ctx.users[0])).to.be.fulfilled;
    });

    it('should write nothing for a non-existent user', async () => {
      await new UserService().patchUser(999999, { firstName: 'Test' }, ctx.users[0]);
      expect(await AuditLogEntry.count({
        where: { action: AuditAction.USER_UPDATE, entityType: AuditEntityType.USER, entityId: '999999' },
      })).to.equal(0);
    });
  });

  describe('acceptToS', () => {
    it('should record accepting the ToS and write no entry for other results', async () => {
      const user = await User.save(Object.assign(new User(), {
        firstName: 'Audit',
        lastName: 'ToS',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
      } as User));
      const version = await TermsOfServiceService.getCurrentVersion();
      try {
        expect(await new UserService().acceptToS(user.id, {
          extensiveDataProcessing: true, version,
        })).to.equal(AcceptTosResult.SUCCESS);

        const filter = {
          action: AuditAction.USER_ACCEPT_TOS,
          entityType: AuditEntityType.USER,
          entityId: String(user.id),
        };
        const entries = await AuditLogEntry.find({ where: filter });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(user.id);
        expect(entries[0].changes).to.deep.equal({
          version,
          extensiveDataProcessing: true,
        });

        expect(await new UserService().acceptToS(user.id, {
          extensiveDataProcessing: true, version,
        })).to.equal(AcceptTosResult.ALREADY_ACCEPTED);
        expect(await new UserService().acceptToS(user.id, {
          extensiveDataProcessing: true, version: '0.1',
        })).to.equal(AcceptTosResult.NOT_CURRENT_VERSION);
        expect(await AuditLogEntry.count({ where: filter })).to.equal(1);
      } finally {
        await TermsOfServiceAcceptance.delete({ userId: user.id });
        await User.delete(user.id);
      }
    });

    it('should accept ToS for user', async () => {
      const user = ctx.users[0];
      const currentVersion = await TermsOfServiceService.getCurrentVersion();
      await TermsOfServiceAcceptance.delete({ userId: user.id });

      const result = await new UserService().acceptToS(user.id, {
        extensiveDataProcessing: true, version: currentVersion,
      });

      expect(result).to.equal(AcceptTosResult.SUCCESS);

      const updatedUser = await User.findOne({ where: { id: user.id } });
      expect(await new TermsOfServiceService().getUserTosStatus(updatedUser)).to.equal(TermsOfServiceStatus.ACCEPTED);
      expect(updatedUser.extensiveDataProcessing).to.be.true;
    });

    it('should return ALREADY_ACCEPTED if user already accepted this ToS version', async () => {
      const user = ctx.users[0];
      const currentVersion = await TermsOfServiceService.getCurrentVersion();

      const result = await new UserService().acceptToS(user.id, {
        extensiveDataProcessing: false, version: currentVersion,
      });

      expect(result).to.equal(AcceptTosResult.ALREADY_ACCEPTED);
    });

    it('should accept once for simultaneous requests', async () => {
      const user = ctx.users[0];
      const version = await TermsOfServiceService.getCurrentVersion();
      await TermsOfServiceAcceptance.delete({ userId: user.id });

      const results = await Promise.all([1, 2, 3].map(() => (
        new UserService().acceptToS(user.id, { extensiveDataProcessing: true, version })
      )));

      expect(results).to.have.members([
        AcceptTosResult.SUCCESS, AcceptTosResult.ALREADY_ACCEPTED, AcceptTosResult.ALREADY_ACCEPTED,
      ]);
      expect(await TermsOfServiceAcceptance.countBy({ userId: user.id, versionNumber: version })).to.equal(1);
    });

    it('should return NOT_CURRENT_VERSION if version is not the current version', async () => {
      const user = ctx.users[0];

      const result = await new UserService().acceptToS(user.id, {
        extensiveDataProcessing: false, version: '0.1',
      });

      expect(result).to.equal(AcceptTosResult.NOT_CURRENT_VERSION);
    });

    it('should accept again after a new version is published', async () => {
      const user = ctx.users[1];
      await TermsOfServiceAcceptance.delete({ userId: user.id });
      await TermsOfServiceAcceptance.save({
        userId: user.id, versionNumber: '0.9',
      } as TermsOfServiceAcceptance);
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.NOT_ACCEPTED);

      const currentVersion = await TermsOfServiceService.getCurrentVersion();
      const result = await new UserService().acceptToS(user.id, {
        extensiveDataProcessing: true, version: currentVersion,
      });

      expect(result).to.equal(AcceptTosResult.SUCCESS);
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.ACCEPTED);
      const acceptances = await new TermsOfServiceService().getAcceptances(user.id);
      expect(acceptances.map((a) => a.versionNumber)).to.have.members(['0.9', currentVersion]);
    });

    it('should return USER_NOT_FOUND for non-existent user', async () => {
      const result = await new UserService().acceptToS(999999, {
        extensiveDataProcessing: false,
        version: await TermsOfServiceService.getCurrentVersion(),
      });
      expect(result).to.equal(AcceptTosResult.USER_NOT_FOUND);
    });

    it('should roll back acceptance, consent change, and Wrapped deletion on failure, then succeed on retry', async () => {
      const user = ctx.users[0];
      const currentVersion = await TermsOfServiceService.getCurrentVersion();
      await TermsOfServiceAcceptance.delete({ userId: user.id });
      await User.update(user.id, { extensiveDataProcessing: true });
      await Wrapped.delete({ userId: user.id });
      await Wrapped.save(Object.assign(new Wrapped(), {
        userId: user.id,
        year: 2021,
        transactionCount: 1,
        transactionPercentile: 50,
        transactionMaxDate: new Date(2021, 0, 1),
        transactionMaxAmount: 1,
        transactionHeatmap: [],
        previousTransactionCount: 0,
        totalSpent: Dinero({ amount: 100 }),
        previousTotalSpent: Dinero({ amount: 0 }),
        borrelSpent: Dinero({ amount: 0 }),
        spentPercentile: 50,
        topProducts: [],
        categories: [],
        hourHistogram: new Array(24).fill(0),
        daytimeTransactionCount: 0,
        itemCount: 1,
        alcoholicItemCount: 0,
        distinctProducts: 1,
        biggestRoundItems: 1,
        biggestRoundSpent: Dinero({ amount: 100 }),
        biggestRoundDate: new Date(2021, 0, 1),
        topUpCount: 0,
        topUpTotal: Dinero({ amount: 0 }),
        fineCount: 0,
        fineTotal: Dinero({ amount: 0 }),
      }));

      const cleanup = WrappedService.prototype.deleteWrappedForUser;
      const failingCleanup = sinon.stub(WrappedService.prototype, 'deleteWrappedForUser')
        .callsFake(async function (this: WrappedService, userId: number) {
          await cleanup.call(this, userId);
          throw new QueryFailedError('DELETE FROM wrapped', [], new Error('Simulated DB failure'));
        });

      try {
        let thrown: unknown;
        try {
          await new UserService().acceptToS(user.id, {
            extensiveDataProcessing: false,
            version: currentVersion,
          });
        } catch (err) {
          thrown = err;
        }
        expect(thrown).to.be.instanceOf(QueryFailedError);
        expect(await TermsOfServiceAcceptance.countBy({ userId: user.id, versionNumber: currentVersion })).to.equal(0);
        expect((await User.findOneByOrFail({ id: user.id })).extensiveDataProcessing).to.be.true;
        expect(await Wrapped.countBy({ userId: user.id, year: 2021 })).to.equal(1);
      } finally {
        failingCleanup.restore();
      }

      const retryResult = await new UserService().acceptToS(user.id, {
        extensiveDataProcessing: false,
        version: currentVersion,
      });
      expect(retryResult).to.equal(AcceptTosResult.SUCCESS);
      expect(await TermsOfServiceAcceptance.countBy({ userId: user.id, versionNumber: currentVersion })).to.equal(1);
      expect((await User.findOneByOrFail({ id: user.id })).extensiveDataProcessing).to.be.false;
      expect(await Wrapped.countBy({ userId: user.id, year: 2021 })).to.equal(0);
    });
  });

  describe('getUserFinancialMutations', () => {
    const typeOf = (mutation: FinancialMutation) => (mutation instanceof Transaction ? 'transaction' : 'transfer');
    const key = (mutation: FinancialMutation) => `${typeOf(mutation)}:${mutation.id}`;

    it('should return combined transactions and transfers', async () => {
      // Prefer a user with transactions, falling back to one with transfers.
      const userWithTransactions = ctx.transactions.find((t) => t.from)?.from;
      const userWithTransfers = ctx.transfers.find((t) => t.from || t.to);
      const user = userWithTransactions || userWithTransfers?.from || ctx.users[0];

      expect(user).to.not.be.undefined;

      const result = await new UserService().getUserFinancialMutations(user, {}, { take: 100, skip: 0 });

      expect(result.records.length).to.be.greaterThan(0);
      expect(result.count).to.be.greaterThan(0);

      result.records.forEach((record) => {
        expect(record instanceof Transaction || record instanceof Transfer).to.be.true;
        expect(record.createdAt).to.be.instanceOf(Date);
      });
    });

    it('should sort mutations by creation date descending', async () => {
      const user = ctx.users[0];

      const result = await new UserService().getUserFinancialMutations(user, {}, { take: 100, skip: 0 });

      if (result.records.length > 1) {
        for (let i = 0; i < result.records.length - 1; i += 1) {
          const currentDate = result.records[i].createdAt.getTime();
          const nextDate = result.records[i + 1].createdAt.getTime();
          expect(currentDate).to.be.greaterThanOrEqual(nextDate);
        }
      }
    });

    it('should apply pagination correctly', async () => {
      const user = ctx.users[0];

      const allResults = await new UserService().getUserFinancialMutations(user, {}, { take: 1000, skip: 0 });
      const paginatedResults = await new UserService().getUserFinancialMutations(user, {}, { take: 5, skip: 2 });

      if (allResults.records.length > 2) {
        expect(paginatedResults.records.length).to.be.at.most(5);
        expect(paginatedResults.count).to.equal(allResults.count);
      }
    });

    it('should return stable pages when mutations share a creation date', async () => {
      const user = ctx.users[0];

      const all = await new UserService().getUserFinancialMutations(user, {}, { take: 1000, skip: 0 });
      const createdAts = all.records.map((r) => r.createdAt.getTime());
      expect(new Set(createdAts).size).to.be.lessThan(createdAts.length);

      for (let take = 1; take <= 5; take += 1) {
        for (let skip = 0; skip < all.records.length; skip += take) {
          const page = await new UserService().getUserFinancialMutations(user, {}, { take, skip });
          expect(page.records.map(key)).to.deep.equal(all.records.slice(skip, skip + take).map(key));
        }
      }
    });

    it('should filter by date range', async () => {
      const user = ctx.users[0];
      const fromDate = new Date('2022-01-01');
      const tillDate = new Date('2023-12-31');

      const result = await new UserService().getUserFinancialMutations(
        user,
        { fromDate, tillDate },
        { take: 100, skip: 0 },
      );

      result.records.forEach((record) => {
        expect(record.createdAt.getTime()).to.be.greaterThanOrEqual(fromDate.getTime());
        expect(record.createdAt.getTime()).to.be.lessThanOrEqual(tillDate.getTime());
      });
    });

    describe('kind filter', () => {
      let kindUser: User;

      beforeAll(async () => {
        kindUser = await User.save(Object.assign(new User(), {
          firstName: 'Kind',
          lastName: 'Filter',
          type: UserType.MEMBER,
          active: true,
        } as User));
        const amount = DineroTransformer.Instance.from(100);
        const save = (fromId: number | null, toId: number | null) => Transfer.save(Object.assign(new Transfer(), {
          fromId, toId, amountInclVat: amount, description: 'kind filter test',
        }));

        await save(null, kindUser.id);
        await save(null, kindUser.id);
        await save(kindUser.id, null);
        await save(kindUser.id, ctx.users[1].id);
        const writeOffTransfer = await save(null, kindUser.id);
        await WriteOff.save(Object.assign(new WriteOff(), { to: kindUser, amount, transfer: writeOffTransfer }));
      });

      const get = (user: User, kind: FinancialMutationKind[], take = 100, skip = 0) => new UserService()
        .getUserFinancialMutations(user, { kind }, { take, skip });

      it('should only return transactions for kind transaction', async () => {
        const user = ctx.users[0];
        const [, expectedCount] = await new TransactionService().getTransactions({}, {}, user);
        expect(expectedCount).to.be.greaterThan(0);

        const result = await get(user, ['transaction'], 1000);
        expect(result.count).to.equal(expectedCount);
        expect(result.records).to.have.lengthOf(expectedCount);
        result.records.forEach((r) => expect(r).to.be.instanceOf(Transaction));

        expect((await get(kindUser, ['transaction'])).count).to.equal(0);
      });

      it('should return every transfer for kind transfer', async () => {
        const result = await get(kindUser, ['transfer']);
        expect(result.count).to.equal(5);
        expect(result.records).to.have.lengthOf(5);
        result.records.forEach((r) => expect(r).to.be.instanceOf(Transfer));
      });

      it('should return all mutations for kinds transaction and transfer', async () => {
        const user = ctx.users[0];
        const all = await new UserService().getUserFinancialMutations(user, {}, { take: 1000, skip: 0 });
        const both = await get(user, ['transaction', 'transfer'], 1000);
        expect(both.count).to.equal(all.count);
      });

      it('should filter on a single transfer category', async () => {
        const result = await get(kindUser, [TransferCategory.MANUAL_CREATION]);
        expect(result.count).to.equal(2);
        expect(result.records).to.have.lengthOf(2);
        result.records.forEach((r) => {
          expect(r).to.be.instanceOf(Transfer);
          expect((r as Transfer).from).to.be.null;
          expect((r as Transfer).writeOff).to.be.null;
        });

        const writeOffs = await get(kindUser, [TransferCategory.WRITE_OFF]);
        expect(writeOffs.count).to.equal(1);
        expect((writeOffs.records[0] as Transfer).writeOff).to.be.instanceOf(WriteOff);
      });

      it('should combine several transfer categories', async () => {
        const result = await get(kindUser, [TransferCategory.MANUAL_CREATION, TransferCategory.WRITE_OFF]);
        expect(result.count).to.equal(3);
        expect(result.records).to.have.lengthOf(3);

        // The uncategorised user-to-user transfer matches no category, only kind 'transfer'.
        const categories = await get(kindUser, [
          TransferCategory.MANUAL_CREATION, TransferCategory.MANUAL_DELETION, TransferCategory.WRITE_OFF,
        ]);
        expect(categories.count).to.equal(4);
      });

      it('should combine transactions with a transfer category', async () => {
        const user = ctx.users[0];
        const transactions = await get(user, ['transaction'], 1000);
        const manual = await get(user, [TransferCategory.MANUAL_CREATION, TransferCategory.MANUAL_DELETION], 1000);
        const combined = await get(user, ['transaction', TransferCategory.MANUAL_CREATION, TransferCategory.MANUAL_DELETION], 1000);
        expect(combined.count).to.equal(transactions.count + manual.count);
        expect(combined.records).to.have.lengthOf(combined.count);
      });

      it('should paginate within the filtered result and count only filtered mutations', async () => {
        const kind: FinancialMutationKind[] = [TransferCategory.MANUAL_CREATION, TransferCategory.WRITE_OFF];
        const all = await get(kindUser, kind);
        const page = await get(kindUser, kind, 2, 1);
        expect(page.count).to.equal(3);
        expect(page.records.map(key)).to.deep.equal(all.records.slice(1, 3).map(key));

        const user = ctx.users[0];
        const allTransactions = await get(user, ['transaction'], 1000);
        const transactionPage = await get(user, ['transaction'], 3, 2);
        expect(transactionPage.count).to.equal(allTransactions.count);
        expect(transactionPage.records.map(key)).to.deep.equal(allTransactions.records.slice(2, 5).map(key));
      });
    });

    describe('cursor pagination', () => {
      const walk = async (user: User, take: number, filters: FinancialMutationsFilterParams = {}) => {
        const keys: string[] = [];
        let cursor: string | null = null;
        do {
          const after = cursor === null ? undefined : decodeFinancialMutationCursor(cursor);
          const page = await new UserService().getUserFinancialMutations(user, filters, { take, skip: 0 }, after);
          expect(page.records.length).to.be.at.most(take);
          keys.push(...page.records.map(key));
          cursor = page.nextCursor;
          expect(keys.length).to.be.at.most(10000);
        } while (cursor !== null);
        return keys;
      };

      const setCreatedAt = async (entity: typeof Transfer | typeof Transaction, id: number, createdAt: string) => {
        const { manager } = Transfer.getRepository();
        const { driver } = manager.connection;
        const table = driver.escape(manager.connection.getMetadata(entity).tableName);
        await manager.query(
          `UPDATE ${table} SET ${driver.escape('createdAt')} = ? WHERE ${driver.escape('id')} = ?`,
          [createdAt, id],
        );
      };

      it.each([
        { filters: {} },
        { filters: { kind: ['transfer'] } },
        { filters: { kind: ['transaction', TransferCategory.MANUAL_CREATION] } },
      ] as { filters: FinancialMutationsFilterParams }[])('should return every mutation once when following cursors ($filters)', async ({ filters }) => {
        const user = ctx.users[0];
        const all = await new UserService().getUserFinancialMutations(user, filters, { take: 1000, skip: 0 });
        expect(all.records.length).to.be.greaterThan(1);

        for (let take = 1; take <= 5; take += 1) {
          expect(await walk(user, take, filters)).to.deep.equal(all.records.map(key));
        }
      });

      it('should only return a next cursor when more mutations follow', async () => {
        const user = ctx.users[0];
        const { count } = await new UserService().getUserFinancialMutations(user, {}, { take: 0, skip: 0 });

        const lastPage = await new UserService().getUserFinancialMutations(user, {}, { take: count, skip: 0 });
        expect(lastPage.nextCursor).to.be.null;

        const page = await new UserService().getUserFinancialMutations(user, {}, { take: count - 1, skip: 0 });
        const last = page.records[count - 2];
        expect(page.nextCursor)
          .to.equal(encodeFinancialMutationCursor({ type: typeOf(last), id: last.id }));

        const rest = await new UserService().getUserFinancialMutations(
          user, {}, { take: 10, skip: 0 }, decodeFinancialMutationCursor(page.nextCursor),
        );
        expect(rest.records).to.have.lengthOf(1);
        expect(rest.count).to.equal(count);
        expect(rest.nextCursor).to.be.null;
      });

      it('should not shift the next page when a mutation is inserted', async () => {
        const user = ctx.users[0];
        const before = await new UserService().getUserFinancialMutations(user, {}, { take: 1000, skip: 0 });
        const first = await new UserService().getUserFinancialMutations(user, {}, { take: 3, skip: 0 });

        const inserted = await Transfer.save(Object.assign(new Transfer(), {
          fromId: null, toId: user.id, amountInclVat: DineroTransformer.Instance.from(100), description: 'cursor test',
        }));
        try {
          const next = await new UserService().getUserFinancialMutations(
            user, {}, { take: 3, skip: 0 }, decodeFinancialMutationCursor(first.nextCursor),
          );
          expect(next.records.map(key)).to.deep.equal(before.records.slice(3, 6).map(key));
          expect(next.count).to.equal(before.count + 1);
        } finally {
          await Transfer.delete(inserted.id);
        }
      });

      it('should order mutations created within the same millisecond by their full precision', async () => {
        const user = await User.save(Object.assign(new User(), {
          firstName: 'Cursor', lastName: 'Precision', type: UserType.MEMBER, active: true,
        } as User));
        const amount = DineroTransformer.Instance.from(100);
        const newTransfer = () => Transfer.save(Object.assign(new Transfer(), {
          fromId: null, toId: user.id, amountInclVat: amount, description: 'precision test',
        }));
        const latest = await newTransfer();
        const oldest = await newTransfer();
        const middle = await Transaction.save(Object.assign(new Transaction(), {
          from: user, createdBy: user, pointOfSale: ctx.transactions[0].pointOfSale, subTransactions: [],
        }));
        // Same millisecond, so a JavaScript Date cannot tell these apart.
        await setCreatedAt(Transfer, latest.id, '2020-01-01 00:00:00.123800');
        await setCreatedAt(Transaction, middle.id, '2020-01-01 00:00:00.123600');
        await setCreatedAt(Transfer, oldest.id, '2020-01-01 00:00:00.123400');
        const expected = [`transfer:${latest.id}`, `transaction:${middle.id}`, `transfer:${oldest.id}`];

        const all = await new UserService().getUserFinancialMutations(user, {}, { take: 10, skip: 0 });
        expect(all.records.map(key)).to.deep.equal(expected);
        expect(await walk(user, 1)).to.deep.equal(expected);
        expect(await walk(user, 2)).to.deep.equal(expected);
      });

      it('should break exact equal-timestamp ties across transfers and transactions without skipping or duplicating', async () => {
        const user = await User.save(Object.assign(new User(), {
          firstName: 'Cursor', lastName: 'Tie', type: UserType.MEMBER, active: true,
        } as User));
        const amount = DineroTransformer.Instance.from(100);
        const newTransfer = () => Transfer.save(Object.assign(new Transfer(), {
          fromId: null, toId: user.id, amountInclVat: amount, description: 'tie test',
        }));
        const newTx = () => Transaction.save(Object.assign(new Transaction(), {
          from: user, createdBy: user, pointOfSale: ctx.transactions[0].pointOfSale, subTransactions: [],
        }));
        const t1 = await newTransfer();
        const t2 = await newTransfer();
        const x1 = await newTx();
        const x2 = await newTx();
        const sameTime = '2020-02-02 00:00:00.500000';
        await setCreatedAt(Transfer, t1.id, sameTime);
        await setCreatedAt(Transfer, t2.id, sameTime);
        await setCreatedAt(Transaction, x1.id, sameTime);
        await setCreatedAt(Transaction, x2.id, sameTime);
        const expected = [`transfer:${t2.id}`, `transfer:${t1.id}`, `transaction:${x2.id}`, `transaction:${x1.id}`];

        expect(await walk(user, 1)).to.deep.equal(expected);
        expect(await walk(user, 2)).to.deep.equal(expected);
      });

      it('should reject oversized or non-canonical cursors', () => {
        const huge = Buffer.from('transfer:99999999999999999999').toString('base64url');
        expect(() => decodeFinancialMutationCursor(huge)).to.throw('Invalid cursor.');
        const padded = `${encodeFinancialMutationCursor({ type: 'transfer', id: 1 })}==`;
        expect(() => decodeFinancialMutationCursor(padded)).to.throw('Invalid cursor.');
      });

      it('should throw for a cursor belonging to another user', async () => {
        const other = await User.save(Object.assign(new User(), {
          firstName: 'Other', lastName: 'User', type: UserType.MEMBER, active: true,
        } as User));
        const otherTransfer = await Transfer.save(Object.assign(new Transfer(), {
          fromId: null, toId: other.id, amountInclVat: DineroTransformer.Instance.from(100), description: 'other user',
        }));
        const otherTx = await Transaction.save(Object.assign(new Transaction(), {
          from: other, createdBy: other, pointOfSale: ctx.transactions[0].pointOfSale, subTransactions: [],
        }));
        await expect(new UserService().getUserFinancialMutations(
          ctx.users[0], {}, { take: 10, skip: 0 }, { type: 'transfer', id: otherTransfer.id },
        )).to.be.rejectedWith(UnknownFinancialMutationCursorError);
        await expect(new UserService().getUserFinancialMutations(
          ctx.users[0], {}, { take: 10, skip: 0 }, { type: 'transaction', id: otherTx.id },
        )).to.be.rejectedWith(UnknownFinancialMutationCursorError);
      });

      it('should throw for a cursor of a mutation that does not exist', async () => {
        await expect(new UserService().getUserFinancialMutations(
          ctx.users[0], {}, { take: 10, skip: 0 }, { type: 'transfer', id: 999999 },
        )).to.be.rejectedWith(UnknownFinancialMutationCursorError);
      });
    });
  });

  describe('areInSameOrgan', () => {
    it('should return true if users are in same organ', async () => {
      if (ctx.organs.length > 0 && ctx.users.length >= 2) {
        const organ = ctx.organs[0];
        const memberUsers = ctx.users.filter((u) => u.type === UserType.MEMBER).slice(0, 2);

        if (memberUsers.length >= 2) {
          await OrganMembership.save({
            userId: memberUsers[0].id,
            organId: organ.id,
            index: 0,
          } as OrganMembership);

          await OrganMembership.save({
            userId: memberUsers[1].id,
            organId: organ.id,
            index: 1,
          } as OrganMembership);

          const result = await new UserService().areInSameOrgan(memberUsers[0].id, memberUsers[1].id);

          expect(result).to.be.true;
        }
      }
    });

    it('should return false if the only shared organ is deleted', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (left: User, right: User) => {
        const organ = await User.save({
          firstName: 'Deleted',
          lastName: 'Organ',
          type: UserType.ORGAN,
          active: false,
          deleted: true,
          tosRequired: false,
        } as User);
        await OrganMembership.save({ user: left, organ, index: 0 } as OrganMembership);
        await OrganMembership.save({ user: right, organ, index: 1 } as OrganMembership);

        expect(await new UserService().areInSameOrgan(left.id, right.id)).to.be.false;
      });
    });

    it('should return false if users are not in same organ', async () => {
      if (ctx.users.length >= 2) {
        const user1 = ctx.users[0];
        const user2 = ctx.users[1];

        const result = await new UserService().areInSameOrgan(user1.id, user2.id);

        expect(result).to.be.false;
      }
    });
  });

  describe('updateUserType', () => {
    it('should record the type change and removed local authenticator', async () => {
      const actor = ctx.users[1];
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Audit',
        lastName: 'Type',
        email: 'audit-type@local.com',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User));
      await LocalAuthenticator.save(Object.assign(new LocalAuthenticator(), {
        userId: target.id,
        user: target,
        hash: 'audit-local-hash',
      }));
      try {
        await new UserService().updateUserType(target, UserType.MEMBER, actor);

        const entries = await AuditLogEntry.find({
          where: {
            entityType: AuditEntityType.USER,
            entityId: String(target.id),
          },
          order: { id: 'ASC' },
        });
        expect(entries.map((entry) => entry.action)).to.deep.equal([
          AuditAction.USER_UPDATE_TYPE,
          AuditAction.USER_DELETE_AUTHENTICATOR,
        ]);
        expect(entries[0].actor.id).to.equal(actor.id);
        expect(entries[0].changes).to.deep.equal({
          type: { before: 'LOCAL_USER', after: 'MEMBER' },
        });
        expect(entries[1].changes).to.deep.equal({ authenticator: 'local' });
      } finally {
        const logs = await NotificationLog.find({ where: { user: { id: target.id } } });
        if (logs.length > 0) await NotificationLog.remove(logs);
        await Task.delete({ recipientId: target.id });
        await User.delete(target.id);
      }
    });

    it('should update userType', async () => {
      const user = ctx.users[0];
      const newType = UserType.ORGAN;

      await new UserService().updateUserType(user, newType, ctx.users[1]);

      await user.reload();

      expect(user.type).to.equal(newType);
    });
    describe('update userType to LOCAL_USER', async () => {
      it('should send email notification with reset link', async () => {
        const user = ctx.users[0];
        const newType = UserType.LOCAL_USER;

        await new UserService().updateUserType(user, newType, ctx.users[1]);

        await new TaskRunner().runOne();
        expect(sendStub.calledOnce).to.be.true;

        const [messagedUser, message] = sendStub.getCall(0).args;
        expect(messagedUser.email).to.equal(user.email);
        expect(message).to.be.instanceOf(UserTypeUpdatedWithReset);
      });
    });
    describe('update userType to MEMBER', async () => {
      it('should send email notification', async () => {
        const user = ctx.users[0];
        const newType = UserType.MEMBER;

        await new UserService().updateUserType(user, newType, ctx.users[1]);

        await new TaskRunner().runOne();
        expect(sendStub.calledOnce).to.be.true;

        const [messagedUser, message] = sendStub.getCall(0).args;
        expect(messagedUser.email).to.equal(user.email);
        expect(message).to.be.instanceOf(UserTypeUpdated);
      });

      it('should remove local authentication for the user', async () => {
        const user = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
        const newType = UserType.MEMBER;

        let localAuth = await LocalAuthenticator.findOne({ where: { user: { id: user.id } }, relations: {
          user: true,
        } });
        expect(localAuth).to.not.be.null;

        await new UserService().updateUserType(user, newType, ctx.users[1]);

        localAuth = await LocalAuthenticator.findOne({ where: { user: { id: user.id } }, relations: {
          user: true,
        } });
        expect(localAuth).to.be.null;
      });

      it('should clear expiryDate and expiryNotificationSent when converting to MEMBER', async () => {
        const user = await User.save(Object.assign(new User(), {
          firstName: 'Expiring',
          lastName: 'Local',
          email: 'expiring-to-member@gewis.nl',
          type: UserType.LOCAL_USER,
          active: true,
          tosRequired: true,
          expiryDate: new Date('2027-01-01T00:00:00Z'),
          expiryNotificationSent: true,
        } as User));

        await new UserService().updateUserType(user, UserType.MEMBER, ctx.users[1]);

        await user.reload();
        expect(user.type).to.equal(UserType.MEMBER);
        expect(user.expiryDate).to.be.null;
        expect(user.expiryNotificationSent).to.be.false;
      });
    });
  });
});