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

import express, { Application } from 'express';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import { SwaggerSpecification } from 'swagger-model-validator';
import { DataSource, In, IsNull, Not } from 'typeorm';
import UserController from '../../../src/controller/user-controller';
import TransactionController from '../../../src/controller/transaction-controller';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import MemberUser from '../../../src/entity/user/member-user';
import BalanceService from '../../../src/service/balance-service';
import Product from '../../../src/entity/product/product';
import { PaginatedProductResponse } from '../../../src/controller/response/product-response';
import ProductService from '../../../src/service/product-service';
import Transaction from '../../../src/entity/transactions/transaction';
import TokenHandler from '../../../src/authentication/token-handler';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import Swagger from '../../../src/start/swagger';
import TokenMiddleware, { RequestWithToken } from '../../../src/middleware/token-middleware';
import ProductCategory from '../../../src/entity/product/product-category';
import Container from '../../../src/entity/container/container';
import { PointOfSaleResponse } from '../../../src/controller/response/point-of-sale-response';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import ProductRevision from '../../../src/entity/product/product-revision';
import ContainerRevision from '../../../src/entity/container/container-revision';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import seedDatabase from '../../seed';
import RbacSeeder from '../../seed/rbac-seeder';
import { verifyUserResponse } from '../validators';
import RoleManager from '../../../src/rbac/role-manager';
import { BaseTransactionResponse, TransactionResponse } from '../../../src/controller/response/transaction-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { TransferResponse } from '../../../src/controller/response/transfer-response';
import { PaginatedBasePayoutRequestResponse } from '../../../src/controller/response/payout-request-response';
import Transfer, { TransferCategory } from '../../../src/entity/transactions/transfer';
import TransferService from '../../../src/service/transfer-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import OrganSetting from '../../../src/entity/organ-setting';
import UserSetting from '../../../src/entity/user-setting';
import UserSettingsStore from '../../../src/user-settings/user-settings-store';
import OrganSettingsStore from '../../../src/organ-settings/organ-settings-store';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import UpdatePinRequest from '../../../src/controller/request/update-pin-request';
import {
  INVALID_PIN,
  ZERO_LENGTH_STRING,
} from '../../../src/controller/request/validators/validation-errors';
import { PaginatedUserResponse, UserResponse, UserSearchResponse } from '../../../src/controller/response/user-response';
import RoleResponse from '../../../src/controller/response/rbac/role-response';
import {
  FinancialMutationResponse,
  PaginatedFinancialMutationResponse,
} from '../../../src/controller/response/financial-mutation-response';
import UpdateLocalRequest from '../../../src/controller/request/update-local-request';
import { AcceptTosRequest } from '../../../src/controller/request/accept-tos-request';
import TermsOfServiceService from '../../../src/service/terms-of-service-service';
import UserService, { AcceptTosResult } from '../../../src/service/user-service';
import TermsOfServiceAcceptance from '../../../src/entity/user/terms-of-service-acceptance';
import { UserTosResponse } from '../../../src/controller/response/terms-of-service-response';
import { UserDataExportResponse } from '../../../src/controller/response/user-data-export-response';
import { CreateUserRequest, UpdateUserRequest } from '../../../src/controller/request/user-request';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import { StripeFactory } from '../../../src/service/stripe-service';
import { StripeDepositResponse } from '../../../src/controller/response/stripe-response';
import UpdateNfcRequest from '../../../src/controller/request/update-nfc-request';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import { truncateAllTables } from '../../helpers/database-helpers';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import PayoutRequestService from '../../../src/service/payout-request-service';
import Role from '../../../src/entity/rbac/role';
import { createTransactions, createValidTransactionRequest } from '../../helpers/transaction-factory';
import { ReportResponse } from '../../../src/controller/response/report-response';
import TransactionService from '../../../src/service/transaction-service';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import { toMySQLString } from '../../../src/helpers/timestamps';
import { encodeFinancialMutationCursor } from '../../../src/helpers/financial-mutation-cursor';
import sinon from 'sinon';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { PdfError } from '../../../src/errors';
import {
  ensureProductionRoles, signTokenFor, tokenFor,
} from '../../helpers/user-factory';
import Dinero from 'dinero.js';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import LocalAuthenticator from '../../../src/entity/authenticator/local-authenticator';
import KeyAuthenticator from '../../../src/entity/authenticator/key-authenticator';
import ResetToken from '../../../src/entity/authenticator/reset-token';
import AuthenticationService from '../../../src/service/authentication-service';
import Task from '../../../src/entity/task';
import TaskRunner from '../../../src/workers/task-runner';
import { sendMail } from '../../root-hooks';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import Permission from '../../../src/entity/rbac/permission';
import Wrapped from '../../../src/entity/wrapped';
import WrappedService from '../../../src/service/wrapped-service';
import WrappedOrganMember from '../../../src/entity/wrapped/wrapped-organ-member';
import Notifier from '../../../src/notifications';
import { NotificationTypes } from '../../../src/notifications/notification-types';
import NotificationLog from '../../../src/entity/notifications/notification-log';
import { NotificationChannels } from '../../../src/entity/notifications/user-notification-preference';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import PayoutRequestStatus, { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import Invoice from '../../../src/entity/invoices/invoice';
import InvoiceStatus, { InvoiceState } from '../../../src/entity/invoices/invoice-status';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import PaymentRequestService from '../../../src/service/payment-request-service';
import { REDACTED_TEXT, REDACTED_USER } from '../../../src/service/user-data-export-service';

describe('UserController', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: UserController,
    userToken: string,
    adminToken: string,
    organMemberToken: string,
    posToken: string,
    deletedUser: User,
    user: CreateUserRequest,
    organ: User,
    tokenHandler: TokenHandler,
    users: User[],
    categories: ProductCategory[],
    products: Product[],
    productRevisions: ProductRevision[],
    containers: Container[],
    containerRevisions: ContainerRevision[],
    pointsOfSale: PointOfSale[],
    pointOfSaleRevisions: PointOfSaleRevision[],
    transactions: Transaction[],
    transfers: Transfer[],
    stripeDeposits: StripeDeposit[],
    userFineGroups: UserFineGroup[],
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    // Expose the connection to afterAll early, so it closes even if this hook times out.
    ctx = { connection } as any;
    const app = express();
    const database = await seedDatabase(new Date('2020-01-01T00:00:00.000Z'), new Date('2023-12-30T23:59:59.000Z'));
    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    ctx = {
      tokenHandler: undefined,
      connection,
      app,
      specification: undefined,
      controller: undefined,
      userToken: undefined,
      adminToken: undefined,
      organMemberToken: undefined,
      posToken: undefined,
      deletedUser: undefined,
      organ: undefined,
      user: {
        firstName: 'Roy',
        lastName: 'Kakkenberg',
        type: UserType.MEMBER,
        email: 'spam@gewis.nl',
        canGoIntoDebt: true,
        ofAge: true,
      } as CreateUserRequest,
      ...database,
    };
    const deletedUser = Object.assign(new User(), {
      firstName: 'Kevin',
      lastName: 'Jilessen',
      type: UserType.MEMBER,
      deleted: true,
      active: true,
      tosRequired: true,
    } as User);
    await User.save(deletedUser);

    ctx.organ = Object.assign(new User(), {
      firstName: 'ORGAN',
      type: UserType.ORGAN,
      deleted: false,
      active: true,
      tosRequired: false,
    } as User);
    await User.save(ctx.organ);

    ctx.users.push(deletedUser);
    ctx.users.push(ctx.organ);
    ctx.deletedUser = deletedUser;

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    ctx.tokenHandler = tokenHandler;
    ctx.userToken = await signTokenFor(ctx.users[0], tokenHandler);
    ctx.adminToken = await signTokenFor(ctx.users[6], tokenHandler, 'admin');
    ctx.organMemberToken = await signTokenFor(ctx.users[7], tokenHandler, 'organ', [ctx.organ]);

    const posUser = await User.save(Object.assign(new User(), {
      firstName: 'POS',
      lastName: 'Terminal',
      type: UserType.POINT_OF_SALE,
      active: true,
      deleted: false,
      tosRequired: false,
    }));
    ctx.posToken = await signTokenFor(posUser, tokenHandler);

    ctx.specification = await Swagger.initialize(ctx.app);
    ctx.controller = new UserController({
      specification: ctx.specification,
      roleManager,
    });

    const transactionController = new TransactionController({
      specification: ctx.specification,
      roleManager,
    });

    ctx.app.use(express.json());
    ctx.app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    ctx.app.use('/users', ctx.controller.getRouter());
    ctx.app.use('/transactions', transactionController.getRouter());

    await Promise.all(ctx.userFineGroups.map(async (g) => {
      g.user.currentFines = g;
      await g.user.save();
    }));
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /users', () => {
    async function queryUserBackend(searchQuery: string) {
      return User.find({ where: { deleted: false } }).then((users) => users.filter((user) => {
        const fullName = `${user.firstName} ${user.lastName}`;
        return (
          user.firstName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          user.lastName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          user.nickname?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          user.email.toLowerCase().includes(searchQuery.toLowerCase())
        );
      }));
    }

    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedUserResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return all users if admin', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const activeUsers = ctx.users.filter((u) => !u.deleted);

      const users = (res.body as PaginatedUserResponse).records;
      const pagination = res.body._pagination as PaginationResult;
      const spec = await Swagger.importSpecification();
      expect(users.length).to.equal(Math.min(activeUsers.length, pagination.take));
      users.forEach((user: UserResponse) => {
        verifyUserResponse(spec, user);
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(activeUsers.length);
    });
    it('should give an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should include email in response for tokens with email permission (admin)', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const users = (res.body as PaginatedUserResponse).records as UserResponse[];
      const usersWithEmail = users.filter((u) => u.email !== undefined && u.email !== null);
      expect(usersWithEmail.length).to.be.greaterThan(0);
    });
    it('should omit email in response for tokens without email permission (POS)', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .set('Authorization', `Bearer ${ctx.posToken}`);
      expect(res.status).to.equal(200);
      const users = (res.body as PaginatedUserResponse).records as UserResponse[];
      users.forEach((u) => {
        expect(u.email).to.be.undefined;
      });
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/users')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const activeUsers = ctx.users.filter((u) => !u.deleted);

      const users = res.body.records as User[];
      const pagination = res.body._pagination as PaginationResult;

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(activeUsers.length);
      expect(users.length).to.be.at.most(take);
    });
    it('should return correct user using search', async () => {
      const searchQuery = 'Firstname1 Last';
      const take = 50;
      const res = await request(ctx.app)
        .get('/users')
        .query({ search: searchQuery, take })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const filteredUsers = await queryUserBackend(searchQuery);
      expect(filteredUsers).length.to.gt(0);
      const users = res.body.records as UserResponse[];
      const pagination = res.body._pagination as PaginationResult;
      const spec = await Swagger.importSpecification();

      users.forEach((user: UserResponse) => {
        verifyUserResponse(spec, user);
      });

      const ids = users.map((u) => u.id);
      filteredUsers.forEach((u) => {
        expect(ids).to.includes(u.id);
      });

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(0);

    });
    it('should return correct user using search on nickname', async () => {
      const searchQuery = ctx.users.find((u) => u.nickname != null).nickname;
      const res = await request(ctx.app)
        .get('/users')
        .query({ search: searchQuery })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const filteredUsers = await queryUserBackend(searchQuery);

      const users = res.body.records as UserResponse[];
      const ids = users.map((u) => u.id);
      filteredUsers.forEach((u) => {
        expect(ids).to.includes(u.id);
      });
    });
    it('should give HTTP 200 when correctly creating and searching for a user', async () => {
      const user: CreateUserRequest = {
        firstName: 'Één bier',
        lastName: 'is geen bier',
        type: UserType.LOCAL_USER,
        email: 'spam@gewis.nl',
        canGoIntoDebt: true,
        ofAge: true,
      };

      const createUserRes = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(user);
      expect(createUserRes.status).to.equal(201);

      const searchQuery = 'Één bier';
      const searchRes = await request(ctx.app)
        .get('/users')
        .query({ search: searchQuery })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(searchRes.status).to.equal(200);

      const filteredUsers = await queryUserBackend(searchQuery);
      expect(filteredUsers).length.to.be.gt(0);
      expect(searchRes.body.records.length).to.equal(filteredUsers.length);
    });
    it('should filter by ofAge without requiring active', async () => {
      const resTrue = await request(ctx.app)
        .get('/users')
        .query({ ofAge: 'true', take: 100 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(resTrue.status).to.equal(200);
      const ofAgeUsers = resTrue.body.records as UserResponse[];
      expect(ofAgeUsers.length).to.be.gt(0);
      expect(ofAgeUsers.every((u) => u.ofAge === true)).to.be.true;

      const resFalse = await request(ctx.app)
        .get('/users')
        .query({ ofAge: 'false', take: 100 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(resFalse.status).to.equal(200);
      const underageUsers = resFalse.body.records as UserResponse[];
      expect(underageUsers.every((u) => u.ofAge === false)).to.be.true;
    });
    it('should filter by deleted without requiring active', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .query({ deleted: 'true', take: 100 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const deletedUsers = res.body.records as UserResponse[];
      expect(deletedUsers.some((u) => u.id === ctx.deletedUser.id)).to.be.true;
      expect(deletedUsers.every((u) => u.deleted === true)).to.be.true;
    });
    it('should document deleted, organ, assignedRoleIds, and valid UserType values in Swagger', async () => {
      const spec = await Swagger.importSpecification();
      const params = (spec as any).paths['/users'].get.parameters as Array<{
        name: string;
        schema?: { enum?: string[] };
      }>;
      const names = params.map((p) => p.name);
      expect(names).to.include.members(['deleted', 'organ', 'assignedRoleIds', 'type']);
      const typeParam = params.find((p) => p.name === 'type');
      expect(typeParam?.schema?.enum).to.include(UserType.INTEGRATION);
      expect(typeParam?.schema?.enum).to.not.include('AUTOMATIC_INVOICE');
    });
  });

  describe('GET /users/nfc/:id', () => {
    it('should return correct model', async () => {
      const user = ctx.users[0];
      const nfc = await NfcAuthenticator.save({
        userId: user.id,
        nfcCode: 'vo-de-ledenABC41',
      });
      const res = await request(ctx.app)
        .get(`/users/nfc/${nfc.nfcCode}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('UserResponse', res.body, false, true).valid).to.be.true;
    });
    it('should return an HTTP 404 if the nfc code does not exist', async () => {
      const res = await request(ctx.app)
        .get('/users/nfc/12345')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'NFC_NOT_FOUND',
        message: 'Unknown NFC code.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const user = ctx.users[0];
      const nfc = await NfcAuthenticator.save({
        userId: user.id,
        nfcCode: 'vo-de-ledenABC41',
      });
      const res = await request(ctx.app)
        .get(`/users/nfc/${nfc.nfcCode}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return the correct user if nfc code is correct', async () => {
      const user = ctx.users[0];
      await User.update(user.id, { expiryDate: new Date('2030-01-01T00:00:00.000Z') });
      const { memberId } = await MemberUser.findOneByOrFail({ userId: user.id });
      const nfc = await NfcAuthenticator.save({
        userId: user.id,
        nfcCode: 'vo-de-ledenABC41',
      });
      try {
        const res = await request(ctx.app)
          .get(`/users/nfc/${nfc.nfcCode}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'UserResponse',
          res.body,
        ).valid).to.be.true;
        expect(res.body.id).to.equal(user.id);
        expect(res.body.memberId).to.equal(memberId);
        expect(res.body.acceptedToS).to.equal(await new TermsOfServiceService().getUserTosStatus(user));
        expect(res.body.expiryDate).to.equal('2030-01-01T00:00:00.000Z');
      } finally {
        await User.update(user.id, { expiryDate: user.expiryDate ?? null });
      }
    });
    it('should return an HTTP 404 if the nfc code belongs to a deleted user', async () => {
      const nfc = await NfcAuthenticator.save({
        userId: ctx.deletedUser.id,
        nfcCode: 'deleted-user-nfc',
      });
      try {
        const res = await request(ctx.app)
          .get(`/users/nfc/${nfc.nfcCode}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'NFC_NOT_FOUND',
          message: 'Unknown NFC code.',
        });
      } finally {
        await NfcAuthenticator.delete({ userId: ctx.deletedUser.id });
      }
    });
  });

  describe('GET /users/user-type/:userType', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get(`/users/user-type/${UserType[UserType.MEMBER]}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedUserResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return all users of type MEMBER if admin', async () => {
      const res = await request(ctx.app)
        .get(`/users/user-type/${UserType[UserType.MEMBER]}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const activeUsers = ctx.users.filter((u) => !u.deleted && u.type === UserType.MEMBER);

      const users = res.body.records as UserResponse[];
      const pagination = res.body._pagination as PaginationResult;
      const spec = await Swagger.importSpecification();
      expect(users.length).to.equal(Math.min(activeUsers.length, pagination.take));
      users.forEach((user: UserResponse) => {
        verifyUserResponse(spec, user);
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(activeUsers.length);
    });
    it('should return all users of type INVOICE if admin', async () => {
      const res = await request(ctx.app)
        .get('/users/user-type/invoice')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const activeUsers = ctx.users.filter((u) => !u.deleted && u.type === UserType.INVOICE);

      const users = res.body.records as UserResponse[];
      const pagination = res.body._pagination as PaginationResult;
      const spec = await Swagger.importSpecification();
      expect(users.length).to.equal(Math.min(activeUsers.length, pagination.take));
      users.forEach((user: UserResponse) => {
        verifyUserResponse(spec, user);
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(activeUsers.length);
    });
    it('should give an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get(`/users/user-type/${UserType.MEMBER}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/users/user-type/member')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const activeUsers = ctx.users.filter((u) => !u.deleted && u.type === UserType.MEMBER);

      const users = res.body.records as User[];
      const pagination = res.body._pagination as PaginationResult;

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(activeUsers.length);
      expect(users.length).to.be.at.most(take);
    });
    it('should give an HTTP 404 when admin requests usertype that does not exist', async () => {
      const res = await request(ctx.app)
        .get('/users/user-type/1000')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
  });

  describe('GET /users/:id', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'UserResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return correct user (myself)', async () => {
      const res = await request(ctx.app)
        .get('/users/1')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      verifyUserResponse(spec, user);
    });
    it('should give an HTTP 403 when requesting different user', async () => {
      const res = await request(ctx.app)
        .get('/users/2')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give an HTTP 403 when requesting different user that does not exist', async () => {
      const res = await request(ctx.app)
        .get('/users/1234')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return correct user when admin requests different user', async () => {
      const res = await request(ctx.app)
        .get('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      verifyUserResponse(spec, user);
    });
    it('should return correct user when user connected via organ', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.organ.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'UserResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should give an HTTP 404 when admin requests different user that does not exist', async () => {
      const res = await request(ctx.app)
        .get('/users/1234')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return HTTP 200 with deleted: true when admin requests deleted user', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'UserResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      const body = res.body as UserResponse;
      expect(body.id).to.equal(ctx.deletedUser.id);
      expect(body.deleted).to.be.true;
    });
    it('should redact email on deleted user when token lacks email permission', async () => {
      const originalEmail = ctx.deletedUser.email;
      ctx.deletedUser.email = 'deleted-audit@gewis.nl';
      await User.save(ctx.deletedUser);
      try {
        const adminRes = await request(ctx.app)
          .get(`/users/${ctx.deletedUser.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(adminRes.status).to.equal(200);
        expect((adminRes.body as UserResponse).deleted).to.be.true;
        expect((adminRes.body as UserResponse).email).to.equal('deleted-audit@gewis.nl');

        const posRes = await request(ctx.app)
          .get(`/users/${ctx.deletedUser.id}`)
          .set('Authorization', `Bearer ${ctx.posToken}`);
        expect(posRes.status).to.equal(200);
        expect((posRes.body as UserResponse).deleted).to.be.true;
        expect((posRes.body as UserResponse).email).to.be.undefined;
      } finally {
        ctx.deletedUser.email = originalEmail;
        await User.save(ctx.deletedUser);
      }
    });
    it('should give an HTTP 401 when the token belongs to a deleted user', async () => {
      // Exercises the default database check of TokenMiddleware
      const deletedUserToken = await signTokenFor(ctx.deletedUser, ctx.tokenHandler);
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}`)
        .set('Authorization', `Bearer ${deletedUserToken}`);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_TOKEN',
        message: 'Invalid token supplied.',
      });
    });
    it('should include email when admin requests a user (all relation)', async () => {
      const res = await request(ctx.app)
        .get('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as UserResponse).email).to.not.be.undefined;
    });
    it('should omit email when POS token requests a user (all relation)', async () => {
      const res = await request(ctx.app)
        .get('/users/1')
        .set('Authorization', `Bearer ${ctx.posToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as UserResponse).email).to.be.undefined;
    });
    it('should include email when user requests their own record (own relation)', async () => {
      // ctx.users[0] maps to user id=1, and ctx.userToken is signed for that user.
      const res = await request(ctx.app)
        .get('/users/1')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as UserResponse).email).to.not.be.undefined;
    });
  });

  describe('GET /users/{id}/members', () => {
    it('should return correct model', async () => {
      const user = await User.findOne({ where: { type: UserType.ORGAN } });
      expect(user).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/members`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'PaginatedUserResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
      expect(res.body.records.length).to.be.greaterThan(0);
    });
    it('should return an HTTP 200 and all the members of the organ', async () => {
      await inUserContext(await (await UserFactory()).clone(3), async (...users: User[]) => {
        const organ = (await User.find({ where: { type: UserType.ORGAN } }))[2];
        const promises: Promise<OrganMembership>[] = [];
        users.forEach((user, index) => {
          const auth = Object.assign(new OrganMembership(), {
            user,
            organ,
            index,
          });
          promises.push(auth.save());
        });
        await Promise.all(promises);

        const res = await request(ctx.app)
          .get(`/users/${organ.id}/members`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        const userIds = users.map((user) => user.id);
        expect((res.body as PaginatedUserResponse).records.map(
          (user) => user.id,
        )).to.deep.equalInAnyOrder(userIds);
      });
    });
    it('should give an HTTP 403 when not admin', async () => {
      const user = await User.findOne({ where: { type: UserType.ORGAN } });
      expect(user).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/members`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give an HTTP 400 if requested user is not of type ORGAN', async () => {
      const user = await User.findOne({ where: { type: UserType.MEMBER } });
      expect(user).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/members`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
    });
    it('should give an http 404 if provided type does not exist', async () => {
      const userId = await User.count() + 1;
      const user = await User.findOne({ where: { id: userId } });
      expect(user).to.be.null;

      const res = await request(ctx.app)
        .get(`/users/${userId}/members`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
  });

  describe('POST /users', () => {
    it('should give an HTTP 403 when not an admin', async () => {
      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(ctx.user);
      expect(res.status).to.equal(403);
    });

    it('should give HTTP 200 when correctly creating user', async () => {
      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.user);
      expect(res.status).to.equal(201);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      verifyUserResponse(spec, user);
    });

    it('should create user without lastName', async () => {
      const userObj = { ...ctx.user };
      delete userObj.lastName;

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(201);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      verifyUserResponse(spec, user);
    });

    it('should create user with empty lastName', async () => {
      const userObj = { ...ctx.user, lastName: '' };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(201);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      verifyUserResponse(spec, user);
    });

    it('should give HTTP 400 when too long lastName', async () => {
      const userObj = { ...ctx.user, lastName: 'ThisIsAStringThatIsMuchTooLongToFitInASixtyFourCharacterStringBox' };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when too long email', async () => {
      const userObj = { ...ctx.user, email: `${'a'.repeat(56)}@gewis.nl` };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when too long nickname', async () => {
      const userObj = { ...ctx.user, nickname: 'a'.repeat(65) };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when no firstName', async () => {
      const userObj = { ...ctx.user };
      delete userObj.firstName;

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when empty firstName', async () => {
      const userObj = { ...ctx.user, firstName: '' };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when too long firstName', async () => {
      const userObj = { ...ctx.user, firstName: 'ThisIsAStringThatIsMuchTooLongToFitInASixtyFourCharacterStringBox' };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when non-existing UserType', async () => {
      const userObj = { ...ctx.user, type: 6969420 };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 400 when new user is already deleted', async () => {
      const userObj = { ...ctx.user, deleted: true };

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(userObj);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 409 when creating a local user with an email already used by another local account', async () => {
      const email = 'duplicate-local@gewis.nl';
      const firstRes = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.user, type: UserType.LOCAL_USER, email });
      expect(firstRes.status).to.equal(201);

      const secondRes = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.user, type: UserType.LOCAL_ADMIN, email });
      expect(secondRes.status).to.equal(409);

      const caseConflictRes = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.user, type: UserType.LOCAL_USER, email: 'Duplicate-Local@GEWIS.nl' });
      expect(caseConflictRes.status).to.equal(409);

      const memberRes = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.user, type: UserType.MEMBER, email });
      expect(memberRes.status).to.equal(201);
    });

    it('should allow creating a local user with an email only used by a soft-deleted local account', async () => {
      const email = 'deleted-local-reuse@gewis.nl';
      await User.save({
        firstName: 'DeletedLocal',
        email,
        type: UserType.LOCAL_USER,
        deleted: true,
        active: false,
        tosRequired: true,
      } as User);

      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.user, type: UserType.LOCAL_USER, email });
      expect(res.status).to.equal(201);
    });

    it('should record the creation in the audit log with the caller as actor', async () => {
      const res = await request(ctx.app)
        .post('/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.user, email: 'audit-create@gewis.nl' });
      expect(res.status).to.equal(201);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_CREATE,
          entityType: AuditEntityType.USER,
          entityId: String(res.body.id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.users[6].id);
      expect(entry.changes).to.deep.equal({ type: UserType[UserType.MEMBER] });
    });
  });

  describe('PATCH /users/:id', () => {
    it('should give HTTP 403 when user is not an admin', async () => {
      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ ofAge: true });
      expect(res.status).to.equal(403);
    });
    it('should correctly change firstName if requester is admin', async () => {
      const firstName = 'Ralf';

      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ firstName });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.firstName).to.deep.equal(firstName);
      verifyUserResponse(spec, user);
    });
    it('should give HTTP 400 if firstName is emtpy', async () => {
      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ firstName: '' });
      expect(res.status).to.equal(400);
    });
    it('should give HTTP 400 if firstName is too long', async () => {
      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ firstName: 'ThisIsAStringThatIsMuchTooLongToFitInASixtyFourCharacterStringBox' });
      expect(res.status).to.equal(400);
    });
    it('should correctly change lastName if requester is admin', async () => {
      const lastName = 'Eemers';

      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ lastName });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.lastName).to.deep.equal(lastName);
      verifyUserResponse(spec, user);
    });
    it('should correctly change lastName to empty string if requester is admin', async () => {
      const lastName = '';

      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ lastName });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.lastName).to.deep.equal(lastName);
      verifyUserResponse(spec, user);
    });
    it('should give HTTP 400 if lastName is too long', async () => {
      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ lastName: 'ThisIsAStringThatIsMuchTooLongToFitInASixtyFourCharacterStringBox' });
      expect(res.status).to.equal(400);
    });
    it('should correctly change nickname if requester is admin', async () => {
      const nickname = 'SudoSOSFeut';

      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ nickname });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.nickname).to.deep.equal(nickname);
      verifyUserResponse(spec, user);
    });
    it('should give HTTP 400 if nickName is too long', async () => {
      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ nickname: 'ThisIsAStringThatIsMuchTooLongToFitInASixtyFourCharacterStringBox' });
      expect(res.status).to.equal(400);
    });
    it('should correctly remove nickname if set to null', async () => {
      const user = ctx.users.find((u) => u.nickname != null);
      const { nickname } = user;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ nickname: null });
      expect(res.status).to.equal(200);
      expect((res.body as UserResponse).nickname).to.be.null;

      // Restore the original nickname for the later tests.
      await User.update(user.id, { nickname });
    });
    ['firstName', 'lastName', 'email'].forEach((field) => {
      it(`should give HTTP 400 if ${field} is null`, async () => {
        const res = await request(ctx.app)
          .patch('/users/1')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ [field]: null });
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FIELD');
      });
    });
    it('should correctly remove nickname if set to empty string', async () => {
      const user = ctx.users.find((u) => u.nickname != null);

      const res = await request(ctx.app)
        .patch('/users/' + user.id)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ nickname: '' });
      expect(res.status).to.equal(200);

      const userResponse = res.body as UserResponse;
      expect(userResponse.nickname).to.be.null;
      expect((await User.findOne({ where: { id: user.id } })).nickname).to.be.null;
    });
    it('should correctly set user inactive if requester is admin', async () => {
      const active = false;

      const res = await request(ctx.app)
        .patch('/users/13')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ active });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.active).to.deep.equal(active);
      verifyUserResponse(spec, user);
    });
    it('should correctly set user active if requester is admin', async () => {
      const active = true;

      const res = await request(ctx.app)
        .patch('/users/12')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ active });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.active).to.deep.equal(active);
      verifyUserResponse(spec, user);
    });
    it('should give HTTP 400 if active is undefined', async () => {
      const res = await request(ctx.app)
        .patch('/users/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ active: undefined });
      expect(res.status).to.equal(400);
    });
    it('should give HTTP 409 when updating a local user email to one already in use by another local user', async () => {
      const first = await User.save({
        firstName: 'LocalOne',
        email: 'local-one@gewis.nl',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User);
      const second = await User.save({
        firstName: 'LocalTwo',
        email: 'local-two@gewis.nl',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User);
      const conflict = await request(ctx.app)
        .patch(`/users/${second.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ email: first.email });
      expect(conflict.status).to.equal(409);

      const caseConflict = await request(ctx.app)
        .patch(`/users/${second.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ email: first.email.toUpperCase() });
      expect(caseConflict.status).to.equal(409);

      const unchanged = await request(ctx.app)
        .patch(`/users/${first.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ email: first.email.toUpperCase() });
      expect(unchanged.status).to.equal(200);
    });
    describe('changing the email of a local account', () => {
      const currentPassword = 'Curr3ntPassword!@';

      async function withLocalUser(
        fields: Partial<User>, fn: (user: User, token: string) => Promise<void>, password: string | undefined = currentPassword,
      ) {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          Object.assign(user, { type: UserType.LOCAL_USER, ...fields });
          await user.save();
          if (password) {
            await new AuthenticationService().setUserAuthenticationHash(user, password, LocalAuthenticator, ctx.users[0]);
          }
          await Task.clear();
          await fn(user, await signTokenFor(user, ctx.tokenHandler));
        });
      }

      const patch = (user: User, token: string, body: object) => request(ctx.app)
        .patch(`/users/${user.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);

      const storedEmail = async (user: User) => (await User.findOneByOrFail({ id: user.id })).email;

      it('should change the email with the current password and mail only the old address', async () => {
        await withLocalUser({ email: 'old-address@example.test' }, async (user, token) => {
          const res = await patch(user, token, { email: 'new-address@example.test', currentPassword });
          expect(res.status).to.equal(200);
          expect(res.body.email).to.equal('new-address@example.test');
          expect(res.body).to.not.have.property('currentPassword');
          expect(await storedEmail(user)).to.equal('new-address@example.test');

          expect(await Task.count()).to.equal(1);
          await new TaskRunner().runOne();
          expect(sendMail).to.have.been.calledOnce;
          const [mail] = sendMail.firstCall.args;
          expect(mail.to).to.equal('old-address@example.test');
          expect(mail.subject).to.equal('Your email address has changed');
          expect(`${mail.text}${mail.html}`).to.not.include('new-address@example.test');
          expect(await NotificationLog.countBy({ user: { id: user.id }, type: NotificationTypes.ChangedEmail })).to.equal(1);

          const entry = await AuditLogEntry.findOneOrFail({
            where: { action: AuditAction.USER_UPDATE, entityType: AuditEntityType.USER, entityId: String(user.id) },
            order: { id: 'DESC' },
          });
          expect(entry.changes).to.deep.equal({ email: { changed: true } });
        });
      });

      it('should give HTTP 403 and change nothing without the correct current password', async () => {
        await withLocalUser({ email: 'guarded@example.test' }, async (user, token) => {
          for (const [body, code] of [
            [{}, 'CURRENT_PASSWORD_REQUIRED'],
            [{ currentPassword: '' }, 'CURRENT_PASSWORD_REQUIRED'],
            [{ currentPassword: 'Wr0ngPassword!@' }, 'INVALID_CURRENT_PASSWORD'],
          ] as const) {
            const res = await patch(user, token, { email: 'attacker@example.test', ...body });
            expect(res.status).to.equal(403);
            expect(res.body.code).to.equal(code);
            expect(ctx.specification.validateModel('UpdateLocalErrorResponse', res.body, false, true).valid).to.be.true;
          }
          expect(await storedEmail(user)).to.equal('guarded@example.test');
          expect(await Task.count()).to.equal(0);
        });
      });

      it('should not let the current password unlock fields the user may not change', async () => {
        await withLocalUser({}, async (user, token) => {
          expect((await patch(user, token, { firstName: 'Mallory', currentPassword })).status).to.equal(403);
        });
      });

      it('should ask a local admin for their own password, but not for that of another user', async () => {
        await withLocalUser({ type: UserType.LOCAL_ADMIN, email: 'own-admin@example.test' }, async (admin) => {
          const role = await Role.findOneByOrFail({ name: 'Super admin' });
          await AssignedRole.save({ userId: admin.id, roleId: role.id } as AssignedRole);
          const token = await signTokenFor(admin, ctx.tokenHandler);
          const res = await patch(admin, token, { email: 'own-admin-new@example.test' });
          expect(res.status).to.equal(403);
          expect(res.body.code).to.equal('CURRENT_PASSWORD_REQUIRED');
        });
        await withLocalUser({ email: 'by-admin@example.test' }, async (user) => {
          expect((await patch(user, ctx.adminToken, { email: 'by-admin-new@example.test' })).status).to.equal(200);
          await new TaskRunner().runOne();
          expect(sendMail.firstCall.args[0].to).to.equal('by-admin@example.test');
        });
      });

      it('should not ask for a password that is not set, or when the email stays the same', async () => {
        await withLocalUser({ email: 'no-password@example.test' }, async (user, token) => {
          expect((await patch(user, token, { email: 'no-password-new@example.test' })).status).to.equal(200);
        }, '');
        await withLocalUser({ email: 'same@example.test' }, async (user, token) => {
          expect((await patch(user, token, { email: 'same@example.test' })).status).to.equal(200);
          expect(await Task.count()).to.equal(0);
        });
      });

      it('should cancel the password reset links of the old address', async () => {
        await withLocalUser({ email: 'reset-old@example.test' }, async (user, token) => {
          const service = new AuthenticationService();
          const { password: resetSecret } = await service.createResetToken(user);
          const isValid = async (accountMail: string) => await service.isResetTokenRequestValid({
            accountMail, token: resetSecret, password: 'N3wPassword!@',
          }) !== undefined;
          expect(await isValid('reset-old@example.test')).to.be.true;

          expect((await patch(user, token, { email: 'reset-new@example.test', currentPassword })).status).to.equal(200);
          expect(await isValid('reset-new@example.test')).to.be.false;
          expect(await ResetToken.countBy({ userId: user.id })).to.equal(0);
        });
      });

      it('should treat a change of capitals as the same address', async () => {
        await withLocalUser({ email: 'Capitals@example.test' }, async (user, token) => {
          await new AuthenticationService().createResetToken(user);
          const res = await patch(user, token, { email: 'capitals@example.test' });
          expect(res.status).to.equal(200);
          expect(await storedEmail(user)).to.equal('capitals@example.test');
          expect(await Task.count()).to.equal(0);
          expect(await ResetToken.countBy({ userId: user.id })).to.equal(1);
        });
      });

      it('should not mail a member whose email changes', async () => {
        await withLocalUser({ type: UserType.MEMBER, email: 'member@example.test' }, async (user) => {
          expect((await patch(user, ctx.adminToken, { email: 'member-new@example.test' })).status).to.equal(200);
          expect(await Task.count()).to.equal(0);
        }, '');
      });
    });
    it('should return 403 when user tries to update own firstName (only admins can)', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ firstName: 'Ralf' });
      expect(res.status).to.equal(403);
    });
    it('should allow user to update extensiveDataProcessing', async () => {
      const processing = ctx.users[0].extensiveDataProcessing;

      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ extensiveDataProcessing: !processing });
      expect(res.status).to.equal(200);

      const user = res.body as UserResponse;
      const spec = await Swagger.importSpecification();
      expect(user.extensiveDataProcessing).to.deep.equal(!processing);
      verifyUserResponse(spec, user);
    });
    it('should expose productSelfService on GET and PATCH /users/:id for organ accounts', async () => {
      const initial = ctx.organ.productSelfService;
      try {
        const patchRes = await request(ctx.app)
          .patch(`/users/${ctx.organ.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ productSelfService: !initial });
        expect(patchRes.status).to.equal(200);
        expect(patchRes.body.productSelfService).to.equal(!initial);
        const spec = await Swagger.importSpecification();
        verifyUserResponse(spec, patchRes.body as UserResponse);

        const getRes = await request(ctx.app)
          .get(`/users/${ctx.organ.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(getRes.status).to.equal(200);
        expect(getRes.body.productSelfService).to.equal(!initial);
        verifyUserResponse(spec, getRes.body as UserResponse);
      } finally {
        ctx.organ.productSelfService = initial;
        await ctx.organ.save();
      }
    });
    it('should return HTTP 400 when attempting to set deleted to true via PATCH', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ deleted: true });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'DELETE_VIA_PATCH_FORBIDDEN',
        message: 'Cannot delete a user via PATCH; use DELETE /users/:id.',
      });
    });
    it('should return HTTP 400 on an empty PATCH body without crashing', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({});
      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
    });
    it('should return HTTP 400 for an invalid or overly long email on PATCH', async () => {
      const invalidRes = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ email: 'not-an-email' });
      expect(invalidRes.status).to.equal(400);
      expect(invalidRes.body).to.deep.equal({
        code: 'INVALID_FIELD',
        message: 'Invalid email.',
      });

      const longRes = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ email: `${'a'.repeat(60)}@gewis.nl` });
      expect(longRes.status).to.equal(400);
      expect(longRes.body).to.deep.equal({
        code: 'INVALID_FIELD',
        message: 'The email field is too long.',
      });
    });
    it('should return HTTP 404 when patching a soft-deleted user', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.deletedUser.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ firstName: 'StillDeleted' });
      expect(res.status).to.equal(404);
    });

    it('should return HTTP 409 when making a user active while their payout request waits', async () => {
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Payout', lastName: 'Patch', type: UserType.LOCAL_USER, active: true, tosRequired: false,
      } as User));
      await generateBalance(500, target.id);
      const { id } = await new PayoutRequestService().createPayoutRequest({
        forId: target.id, bankAccountName: 'Payout Patch', bankAccountNumber: 'NL22ABNA0528195913',
      }, target);
      const patch = (body: object) => request(ctx.app)
        .patch(`/users/${target.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body);

      const refused = await patch({ firstName: 'Refused', active: true });
      expect(refused.status).to.equal(409);
      expect(refused.body.code).to.equal('PAYOUT_REQUEST_OPEN');
      expect(ctx.specification.validateModel('UserErrorResponse', refused.body, false, true).valid).to.be.true;

      const renamed = await patch({ lastName: 'Renamed', active: false });
      expect(renamed.status).to.equal(200);
      expect(renamed.body).to.deep.include({ firstName: 'Payout', lastName: 'Renamed', active: false });

      await new PayoutRequestService().updateStatus(id, PayoutRequestState.APPROVED, ctx.users[6], {
        amount: 500, currency: 'EUR', precision: 2,
      });
      const activated = await patch({ active: true });
      expect(activated.status).to.equal(200);
      expect(activated.body.active).to.be.true;
    });

    it('should record updates to another user with the admin as actor and skip unchanged updates', async () => {
      const target = await User.save(Object.assign(new User(), {
        firstName: 'Audit Before',
        lastName: 'Patch',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User));
      const res = await request(ctx.app)
        .patch(`/users/${target.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ firstName: 'Audit After' });
      expect(res.status).to.equal(200);

      const filter = {
        action: AuditAction.USER_UPDATE,
        entityType: AuditEntityType.USER,
        entityId: String(target.id),
      };
      const entries = await AuditLogEntry.find({ where: filter });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.users[6].id);
      expect(entries[0].changes).to.deep.equal({
        firstName: { changed: true },
      });

      const unchangedRes = await request(ctx.app)
        .patch(`/users/${target.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ firstName: 'Audit After' });
      expect(unchangedRes.status).to.equal(200);
      expect(await AuditLogEntry.count({ where: filter })).to.equal(1);
    });
  });

  describe('DELETE /users/:id', () => {
    const createUserWithoutBalance = () => User.save(Object.assign(new User(), {
      firstName: 'Zero',
      lastName: 'Balance',
      type: UserType.LOCAL_USER,
      active: true,
      canGoIntoDebt: true,
    } as User));

    it('should give HTTP 403 when user is not an admin', async () => {
      const res = await request(ctx.app)
        .delete('/users/24')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should correctly delete user if requester is admin', async () => {
      const user = await createUserWithoutBalance();
      let res = await request(ctx.app)
        .delete(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const deletedUser = await User.findOne({ where: { id: user.id } });
      expect(deletedUser.deleted).to.be.true;
      expect(deletedUser.active).to.be.false;
      expect(deletedUser.canGoIntoDebt).to.be.false;

      // Deleted user remains readable for auditing with deleted: true
      res = await request(ctx.app)
        .get(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as UserResponse).deleted).to.be.true;
      expect((res.body as UserResponse).active).to.be.false;
      expect((res.body as UserResponse).canGoIntoDebt).to.be.false;
    });

    it('should give HTTP 404 when deleting an already soft-deleted user', async () => {
      const res = await request(ctx.app)
        .delete(`/users/${ctx.deletedUser.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });

    it('should remove the user NFC authenticator when deleting a user', async () => {
      const user = await createUserWithoutBalance();
      await NfcAuthenticator.save({ userId: user.id, nfcCode: 'deletedUserNfcToRemove' });

      const res = await request(ctx.app)
        .delete(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(await NfcAuthenticator.count({ where: { userId: user.id } })).to.equal(0);
    });

    it('should give HTTP 409 if user has a non-zero balance', async () => {
      const userId = 24;
      const balance = await new BalanceService().getBalance(userId);
      expect(balance.amount.amount).to.not.equal(0);

      const res = await request(ctx.app)
        .delete(`/users/${userId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'NON_ZERO_BALANCE',
        message: 'Cannot delete user with non-zero balance.',
      });

      const user = await User.findOne({ where: { id: userId } });
      expect(user.deleted).to.be.false;
    });

    it('should give HTTP 409 while a deposit to the user is processing', async () => {
      const user = await createUserWithoutBalance();
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'pi_delete_user_processing', amount: DineroTransformer.Instance.from(1000),
      });
      await StripeDeposit.save({ stripePaymentIntent, to: user });
      const retrieve = sinon.stub().resolves({ status: 'processing' });
      const factoryStub = sinon.stub(StripeFactory, 'create').returns({ paymentIntents: { retrieve } } as any);

      try {
        const res = await request(ctx.app)
          .delete(`/users/${user.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('DEPOSIT_PENDING');
        expect(res.body.message).to.include(String(stripePaymentIntent.id));
        expect(ctx.specification.validateModel('OpenDepositsErrorResponse', res.body, false, true).valid).to.be.true;
      } finally {
        factoryStub.restore();
      }

      const dbUser = await User.findOne({ where: { id: user.id } });
      expect(dbUser.deleted).to.be.false;
      expect(dbUser.active).to.be.true;
    });

    it('should give HTTP 409 while a payment-request intent for the user is processing', async () => {
      const user = await createUserWithoutBalance();
      const paymentRequest = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: user,
        createdBy: ctx.users[6],
        amount: DineroTransformer.Instance.from(1000),
        expiresAt: new Date(Date.now() + 86400000),
      }));
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: `pi_delete_user_pr_processing_${paymentRequest.id}`,
        amount: DineroTransformer.Instance.from(1000),
      });
      await PaymentRequestAttempt.save({
        paymentRequestUuid: paymentRequest.id,
        paymentIntentId: stripePaymentIntent.id,
      });
      const retrieve = sinon.stub().resolves({ status: 'processing' });
      const factoryStub = sinon.stub(StripeFactory, 'create').returns({ paymentIntents: { retrieve } } as any);

      try {
        const res = await request(ctx.app)
          .delete(`/users/${user.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('DEPOSIT_PENDING');
        expect(res.body.message).to.include(String(stripePaymentIntent.id));
        expect(ctx.specification.validateModel('OpenDepositsErrorResponse', res.body, false, true).valid).to.be.true;
      } finally {
        factoryStub.restore();
      }

      const dbUser = await User.findOne({ where: { id: user.id } });
      expect(dbUser.deleted).to.be.false;
      expect(dbUser.active).to.be.true;
    });

    it('should give HTTP 404 if admin and user does not exist', async () => {
      const res = await request(ctx.app)
        .delete('/users/1234')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });

    it('should give HTTP 400 if admin requests to delete itself', async () => {
      const res = await request(ctx.app)
        .delete('/users/7')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
    });

    it('should give HTTP 404 if trying to delete user twice', async () => {
      const user = await createUserWithoutBalance();
      const res = await request(ctx.app)
        .delete(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const res2 = await request(ctx.app)
        .delete(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res2.status).to.equal(404);
    });

    it('should record the deletion in the audit log with the caller as actor', async () => {
      const user = await createUserWithoutBalance();
      const res = await request(ctx.app)
        .delete(`/users/${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_DELETE,
          entityType: AuditEntityType.USER,
          entityId: String(user.id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.users[6].id);
      expect(entry.changes).to.deep.equal({ type: UserType[UserType.LOCAL_USER] });
    });
  });

  describe('POST /users/:id/reopen', () => {
    const createUser = (fields: Partial<User> = {}) => User.save(Object.assign(new User(), {
      firstName: 'Reopened',
      lastName: 'Account',
      type: UserType.MEMBER,
      active: true,
      canGoIntoDebt: true,
      ...fields,
    } as User));

    const deleteUser = async (id: number) => {
      const res = await request(ctx.app)
        .delete(`/users/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
    };

    const reopen = (id: number, token = ctx.adminToken) => request(ctx.app)
      .post(`/users/${id}/reopen`)
      .set('Authorization', `Bearer ${token}`);

    const countReopenEntries = (id: number) => AuditLogEntry.count({
      where: { action: AuditAction.USER_REOPEN, entityType: AuditEntityType.USER, entityId: String(id) },
    });

    it('should let an admin find a deleted user and reopen the account as inactive', async () => {
      const user = await createUser({ lastName: 'Findable' });
      await deleteUser(user.id);

      const list = await request(ctx.app)
        .get('/users')
        .query({ deleted: true, search: 'Reopened Findable' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(list.status).to.equal(200);
      expect((list.body as PaginatedUserResponse).records.map((u) => u.id)).to.deep.equal([user.id]);

      const res = await reopen(user.id);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('UserResponse', res.body, false, true).valid).to.be.true;
      expect(res.body).to.include({
        id: user.id,
        deleted: false,
        active: false,
        canGoIntoDebt: false,
        acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
      });

      const stored = await User.findOneByOrFail({ id: user.id });
      expect(stored).to.include({ deleted: false, active: false, canGoIntoDebt: false });

      const entry = await AuditLogEntry.findOneOrFail({
        where: { action: AuditAction.USER_REOPEN, entityType: AuditEntityType.USER, entityId: String(user.id) },
      });
      expect(entry.actor.id).to.equal(ctx.users[6].id);
      expect(entry.changes).to.deep.equal({ type: UserType.MEMBER });
    });

    it('should give HTTP 403 and keep the account closed without permission to delete users', async () => {
      const user = await createUser();
      await deleteUser(user.id);

      const res = await reopen(user.id, ctx.userToken);
      expect(res.status).to.equal(403);
      expect((await User.findOneByOrFail({ id: user.id })).deleted).to.be.true;
    });

    it('should give HTTP 403 with only an organ grant and a token that still lists the closed organ', async () => {
      await new RbacSeeder().seed([{
        name: 'Organ user deleter',
        permissions: { User: { delete: { organ: new Set(['*']) } } },
        assignmentCheck: async () => true,
      }]);
      const organ = await createUser({ type: UserType.ORGAN });
      const { user } = await ctx.tokenHandler.verifyToken(ctx.userToken);
      const token = await ctx.tokenHandler.signToken({
        user, organs: [organ], roles: ['User', 'Organ user deleter'],
      }, '1');
      const closed = await request(ctx.app)
        .delete(`/users/${organ.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(closed.status).to.equal(204);

      const res = await reopen(organ.id, token);
      expect(res.status).to.equal(403);
      expect((await User.findOneByOrFail({ id: organ.id })).deleted).to.be.true;
    });

    it('should give HTTP 404 if the user does not exist', async () => {
      const res = await reopen(123456);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
    });

    it('should give HTTP 409 and keep the account active if the user is not deleted', async () => {
      const user = await createUser();

      const res = await reopen(user.id);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_NOT_DELETED');
      expect(ctx.specification.validateModel('UserErrorResponse', res.body, false, true).valid).to.be.true;
      expect((await User.findOneByOrFail({ id: user.id })).active).to.be.true;
      expect(await countReopenEntries(user.id)).to.equal(0);
    });

    it('should give HTTP 400 for the user of a deleted point of sale', async () => {
      const user = await createUser({ type: UserType.POINT_OF_SALE, active: false, deleted: true });

      const res = await reopen(user.id);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_USER_TYPE');
      expect((await User.findOneByOrFail({ id: user.id })).deleted).to.be.true;
      expect(await countReopenEntries(user.id)).to.equal(0);
    });

    it('should give HTTP 409 if another local account took the email address', async () => {
      const email = 'reopen-taken@example.com';
      const user = await createUser({ type: UserType.LOCAL_USER, email });
      await deleteUser(user.id);
      const successor = await createUser({ type: UserType.LOCAL_USER, email: email.toUpperCase() });

      const refused = await reopen(user.id);
      expect(refused.status).to.equal(409);
      expect(refused.body.code).to.equal('EMAIL_ALREADY_IN_USE');
      expect((await User.findOneByOrFail({ id: user.id })).deleted).to.be.true;

      await deleteUser(successor.id);
      expect((await reopen(user.id)).status).to.equal(200);
    });
  });

  describe('GET /users/:id/products', () => {
    /** Expects the products of the user and of the organs the user is a member of. */
    async function expectOwnedProducts(body: PaginatedProductResponse, userId: number) {
      const memberships = await OrganMembership.find({ where: { userId } });
      const ownerIds = [userId, ...memberships.map((m) => m.organId)];
      const expected = await Product.count({ where: { owner: { id: In(ownerIds) } } });
      expect(expected).to.be.greaterThan(0);
      expect(body._pagination.count).to.equal(expected);
      expect(body.records).to.not.be.empty;
      body.records.forEach((product) => expect(product.owner.id).to.be.oneOf(ownerIds));
    }

    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/users/1/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should give correct owned products for user', async () => {
      const res = await request(ctx.app)
        .get('/users/1/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      await expectOwnedProducts(res.body, 1);
    });
    it('should give an HTTP 403 when user requests products (s)he does not own', async () => {
      const res = await request(ctx.app)
        .get('/users/2/products')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give an HTTP 403 when user requests products from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/1234/products')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give correct owned products for admin', async () => {
      const res = await request(ctx.app)
        .get('/users/2/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      await expectOwnedProducts(res.body, 2);
    });
    it('should give an HTTP 404 when admin requests products from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/1234/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should filter user products by alcoholic query parameter', async () => {
      const created = await new ProductService().createProduct({
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'User Zero Alcohol Drink',
        featured: false,
        preferred: false,
        priceList: true,
        ownerId: 1,
        priceInclVat: {
          amount: 100,
          currency: 'EUR',
          precision: 2,
        },
      }, await User.findOneByOrFail({ id: 1 }));

      try {
        const alcRes = await request(ctx.app)
          .get('/users/1/products')
          .query({ alcoholic: 'true', take: 500 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(alcRes.status).to.equal(200);
        const alcRecords = alcRes.body.records as { id: number; alcoholPercentage: number }[];
        expect(alcRecords.length).to.be.greaterThan(0);
        alcRecords.forEach((p) => expect(p.alcoholPercentage).to.be.greaterThan(0));
        expect(alcRecords.some((p) => p.id === created.productId)).to.be.false;

        const nonAlcRes = await request(ctx.app)
          .get('/users/1/products')
          .query({ alcoholic: 'false', take: 500 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(nonAlcRes.status).to.equal(200);
        const nonAlcRecords = nonAlcRes.body.records as { id: number; alcoholPercentage: number }[];
        expect(nonAlcRecords.length).to.be.greaterThan(0);
        nonAlcRecords.forEach((p) => expect(p.alcoholPercentage).to.equal(0));
        expect(nonAlcRecords.some((p) => p.id === created.productId)).to.be.true;
      } finally {
        await ProductRevision.delete({ productId: created.productId });
        await Product.delete({ id: created.productId });
      }
    });
  });

  describe('GET /users/:id/containers', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/users/1/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedContainerResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should give an HTTP 200 when requesting containers as admin', async () => {
      const res = await request(ctx.app)
        .get('/users/1/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
    });
    it('should give an HTTP 403 when user requests containers (s)he does not own', async () => {
      const res = await request(ctx.app)
        .get('/users/2/containers')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give an HTTP 403 when user requests containers from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/1234/containers')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give correct owned containers for admin', async () => {
      const res = await request(ctx.app)
        .get('/users/2/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
    });
    it('should give an HTTP 404 when admin requests containers from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/1234/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should filter user containers by containerName and public and return 400 on invalid filters', async () => {
      const allRes = await request(ctx.app)
        .get('/users/1/containers')
        .query({ take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(allRes.status).to.equal(200);
      const allRecords = allRes.body.records as { id: number; name: string; public: boolean }[];
      expect(allRecords.length).to.be.greaterThan(0);

      const expectedPublicIds = allRecords.filter((c) => c.public).map((c) => c.id);
      const expectedPrivateIds = allRecords.filter((c) => !c.public).map((c) => c.id);

      const publicRes = await request(ctx.app)
        .get('/users/1/containers')
        .query({ public: 'true', ownerId: 'ignored-invalid-id', take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(publicRes.status).to.equal(200);
      const publicRecords = publicRes.body.records as { id: number; public: boolean }[];
      expect(publicRecords.map((c) => c.id)).to.have.members(expectedPublicIds);
      publicRecords.forEach((c) => expect(c.public).to.be.true);

      const privateRes = await request(ctx.app)
        .get('/users/1/containers')
        .query({ public: 'false', take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(privateRes.status).to.equal(200);
      const privateRecords = privateRes.body.records as { id: number; public: boolean }[];
      expect(privateRecords.map((c) => c.id)).to.have.members(expectedPrivateIds);
      privateRecords.forEach((c) => expect(c.public).to.be.false);

      const target = allRecords[0];
      const needle = target.name.slice(1, Math.min(target.name.length, 6));
      const nameRes = await request(ctx.app)
        .get('/users/1/containers')
        .query({ containerName: needle })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(nameRes.status).to.equal(200);
      const nameRecords = nameRes.body.records as { id: number; name: string }[];
      expect(nameRecords.some((c) => c.id === target.id)).to.be.true;
      nameRecords.forEach((c) => expect(c.name.toLowerCase()).to.include(needle.toLowerCase()));

      const badRes = await request(ctx.app)
        .get('/users/1/containers')
        .query({ containerName: ['a', 'b'] })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badRes.status).to.equal(400);
      expect(badRes.body.code).to.equal('INVALID_FILTER');
    });
  });

  describe('GET /users/:id/points-of-sale', () => {
    it('lists the operator-owned tills in the till switcher', async () => {
      const till = ctx.pointsOfSale.find((p) => !p.deletedAt && p.owner.type === UserType.LOCAL_ADMIN);
      const operator = await User.findOneByOrFail({ id: till.owner.id });
      const token = await signTokenFor(operator, ctx.tokenHandler, 'operator', [], till.id);
      const res = await request(ctx.app)
        .get(`/users/${operator.id}/points-of-sale`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
      expect(res.body.records.map((p: PointOfSaleResponse) => p.id)).to.include(till.id);

      const denied = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/points-of-sale`)
        .set('Authorization', `Bearer ${token}`);
      expect(denied.status).to.equal(403);
    });

    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/users/1/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'PaginatedPointOfSaleResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
      expect(res.body.records.length).to.be.greaterThan(0);
    });
    it('should give an HTTP 200 when requesting points of sale as admin', async () => {
      const res = await request(ctx.app)
        .get('/users/1/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
    });
    it('should give an HTTP 403 when user requests points of sale (s)he does not own', async () => {
      const res = await request(ctx.app)
        .get('/users/2/points-of-sale')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give an HTTP 403 when user requests points of sale from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/1234/points-of-sale')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give correct owned points of sale for admin', async () => {
      const res = await request(ctx.app)
        .get('/users/2/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
    });
    it('should give an HTTP 404 when admin requests points of sale from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/1234/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
  });

  describe('GET /users/:id/transactions', () => {
    it('should return correct model', async () => {
      const user = ctx.users[0];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/transactions`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBaseTransactionResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should give correct transactions from/to user', async () => {
      const user = ctx.users[0];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/transactions`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);

      const transactions = res.body.records as TransactionResponse[];

      const actualTransactions = await ctx.connection.createQueryBuilder(Transaction, 'transaction')
        .leftJoinAndSelect('transaction.from', 'from')
        .leftJoinAndSelect('transaction.createdBy', 'createdBy')
        .leftJoinAndSelect('transaction.pointOfSale', 'pointOfSaleRev')
        .leftJoinAndSelect('pointOfSaleRev.pointOfSale', 'pointOfSale')
        .leftJoin('transaction.subTransactions', 'subTransaction')
        .leftJoin('subTransaction.subTransactionRows', 'subTransactionRow')
        .where('transaction.fromId = :userId OR transaction.createdById = :userId OR subTransaction.toId = :userId', { userId: user.id })
        .distinct(true)
        .getRawMany();

      expect(transactions.length).to.equal(Math.min(23, actualTransactions.length));
      expect(transactions.map((t) => t.id)).to.deep.equalInAnyOrder(
        actualTransactions.map((t) => t.transaction_id),
      );
    });
    it('should give an HTTP 403 when user requests transactions from someone else', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id + 1}/transactions`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should give transactions when admin requests transactions from someone else', async () => {
      const user = ctx.users[ctx.users.length - 3];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/transactions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const transactions = res.body.records as TransactionResponse[];

      const actualTransactions = await ctx.connection.createQueryBuilder(Transaction, 'transaction')
        .leftJoinAndSelect('transaction.from', 'from')
        .leftJoinAndSelect('transaction.createdBy', 'createdBy')
        .leftJoinAndSelect('transaction.pointOfSale', 'pointOfSaleRev')
        .leftJoinAndSelect('pointOfSaleRev.pointOfSale', 'pointOfSale')
        .leftJoin('transaction.subTransactions', 'subTransaction')
        .leftJoin('subTransaction.subTransactionRows', 'subTransactionRow')
        .where('transaction.fromId = :userId OR subTransaction.toId = :userId', { userId: user.id })
        .distinct(true)
        .getRawMany();

      expect(transactions.length).to.equal(Math.min(23, actualTransactions.length));
      expect(transactions.map((t) => t.id)).to.deep.equalInAnyOrder(
        actualTransactions.map((t) => t.transaction_id),
      );
    });
    it('should give an HTTP 404 when admin requests transactions from unknown user', async () => {
      const res = await request(ctx.app)
        .get('/users/12345/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });

    describe('with includeProducts', () => {
      let user: User;
      let buySale: Transaction;
      let sellSale: Transaction;
      let deletedProduct: ProductRevision;

      beforeAll(async () => {
        user = ctx.users[6];
        const sellerContainer = ctx.containerRevisions.find((container) => container.container.owner.id === user.id
          && container.products.length > 0);
        expect(sellerContainer).to.not.be.undefined;
        const otherContainer = ctx.containerRevisions.find((container) => container.container.owner.id !== user.id
          && container.products.some((product) => product.product.deletedAt != null));
        expect(otherContainer).to.not.be.undefined;
        deletedProduct = otherContainer.products.find((product) => product.product.deletedAt != null);
        expect(deletedProduct).to.not.be.undefined;
        const sellerPos = ctx.pointOfSaleRevisions.find((pos) => pos.pointOfSale.owner.id === user.id
          && pos.pointOfSale.deletedAt == null);
        const buyerPos = ctx.pointOfSaleRevisions.find((pos) => pos.pointOfSale.owner.id === otherContainer.container.owner.id
          && pos.pointOfSale.deletedAt == null);
        expect(sellerPos).to.not.be.undefined;
        expect(buyerPos).to.not.be.undefined;
        const otherBuyer = ctx.users.find((candidate) => candidate.id !== user.id
          && candidate.id !== otherContainer.container.owner.id
          && candidate.active
          && ![UserType.POINT_OF_SALE, UserType.INVOICE].includes(candidate.type));
        expect(otherBuyer).to.not.be.undefined;

        sellSale = await Transaction.save(Object.assign(new Transaction(), {
          from: otherBuyer,
          createdBy: otherBuyer,
          pointOfSale: sellerPos,
          subTransactions: [Object.assign(new SubTransaction(), {
            to: user,
            container: sellerContainer,
            subTransactionRows: [Object.assign(new SubTransactionRow(), {
              product: sellerContainer.products[0],
              amount: 2,
            })],
          })],
        }));
        buySale = await Transaction.save(Object.assign(new Transaction(), {
          from: user,
          createdBy: user,
          pointOfSale: buyerPos,
          subTransactions: [Object.assign(new SubTransaction(), {
            to: otherContainer.container.owner,
            container: otherContainer,
            subTransactionRows: [Object.assign(new SubTransactionRow(), {
              product: deletedProduct,
              amount: 3,
            })],
          })],
        }));
      });

      afterAll(async () => {
        const ids = [buySale, sellSale]
          .filter((sale): sale is Transaction => sale !== undefined)
          .map((sale) => sale.id);
        if (ids.length > 0) await Transaction.delete({ id: In(ids) });
      });

      const fetchUserTransactions = (query: Record<string, string | number | boolean> = {}) => request(ctx.app)
        .get(`/users/${user.id}/transactions`)
        .query({ take: 100, ...query })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      it('includes the products of buyer and seller sales once and matches GET /transactions/:id', async () => {
        const res = await fetchUserTransactions({ includeProducts: true });
        expect(res.status).to.equal(200);
        const records = res.body.records as BaseTransactionResponse[];
        const ids = records.map((record) => record.id);
        expect(new Set(ids).size).to.equal(ids.length);
        expect(ids.filter((id) => id === buySale.id)).to.have.lengthOf(1);
        expect(ids.filter((id) => id === sellSale.id)).to.have.lengthOf(1);

        for (const sale of [buySale, sellSale]) {
          const record = records.find((transaction) => transaction.id === sale.id);
          expect(record).to.not.be.undefined;
          const single = await request(ctx.app)
            .get(`/transactions/${sale.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(single.status).to.equal(200);
          expect(record.subTransactions).to.deep.equal(single.body.subTransactions);
          expect(record.value).to.deep.equal(single.body.totalPriceInclVat);
        }

        const buyRecord = records.find((transaction) => transaction.id === buySale.id);
        const deletedRow = buyRecord.subTransactions
          .flatMap((sub) => sub.subTransactionRows)
          .find((row) => row.product.id === deletedProduct.productId
            && row.product.revision === deletedProduct.revision);
        expect(deletedRow).to.not.be.undefined;
        expect(deletedRow.amount).to.equal(3);
        const sellRecord = records.find((transaction) => transaction.id === sellSale.id);
        expect(sellRecord.subTransactions.every((sub) => sub.to.id === user.id)).to.be.true;
      });

      it('omits subTransactions by default and keeps records and count unchanged with includeProducts', async () => {
        const plain = await fetchUserTransactions();
        const withProducts = await fetchUserTransactions({ includeProducts: true });
        expect(plain.status).to.equal(200);
        expect(withProducts.status).to.equal(200);

        const plainRecords = plain.body.records as BaseTransactionResponse[];
        const productRecords = withProducts.body.records as BaseTransactionResponse[];
        plainRecords.forEach((record) => {
          expect(record).to.not.have.property('subTransactions');
        });
        productRecords.forEach((record) => {
          expect(record.subTransactions).to.be.an('array');
        });
        expect(productRecords.map(({ subTransactions, ...record }) => record)).to.deep.equal(plainRecords);
        expect(withProducts.body._pagination).to.deep.equal(plain.body._pagination);
      });

      it('returns HTTP 400 INVALID_FILTER for invalid includeProducts or fromId values', async () => {
        const includeProducts = await fetchUserTransactions({ includeProducts: 'maybe' });
        expect(includeProducts.status).to.equal(400);
        expect(includeProducts.body.code).to.equal('INVALID_FILTER');
        const fromId = await fetchUserTransactions({ fromId: 'not-a-number' });
        expect(fromId.status).to.equal(400);
        expect(fromId.body.code).to.equal('INVALID_FILTER');
      });
    });
  });
  describe('GET /users/:id/transfers', () => {
    it('should return correct model', async () => {
      const user = ctx.users[0];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/transfers`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'PaginatedTransferResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
    });
    it('should give correct transfers from/to/created by user', async () => {
      const user = ctx.users[0];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/transfers`)
        .query({ take: 99999, skip: 0 })
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);

      const tranfers = res.body.records as TransferResponse[];

      const actualTransfers = await Transfer.createQueryBuilder('transfer')
        .select('transfer.id as id')
        .where('transfer.fromId = :userId or transfer.toId = :userId', { userId: user.id })
        .distinct(true)
        .getRawMany();
      expect(tranfers.length).to.equal(Math.min(23, actualTransfers.length));
      tranfers.forEach((t) => {
        const found = actualTransfers.find((at) => at.id === t.id);
        expect(found).to.not.be.undefined;
      });
    });
    it('should return the transfers of a deleted user with the all grant', async () => {
      const user = ctx.users[0];
      const count = await Transfer.count({ where: [{ from: { id: user.id } }, { to: { id: user.id } }] });
      expect(count).to.be.greaterThan(0);

      await User.update(user.id, { deleted: true });
      try {
        const res = await request(ctx.app)
          .get(`/users/${user.id}/transfers`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(res.body._pagination.count).to.equal(count);
      } finally {
        await User.update(user.id, { deleted: false });
      }
    });
    it('should return an HTTP 404 for an unknown user', async () => {
      const res = await request(ctx.app)
        .get(`/users/${(await User.count()) + 1000}/transfers`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
    });
  });

  describe('GET /users/:id/payout-requests', () => {
    let requester: User;
    let other: User;
    // In creation order. The list is ordered by the last status change instead.
    let denied: PayoutRequest;
    let waiting: PayoutRequest;
    let approved: PayoutRequest;
    let othersRequest: PayoutRequest;
    let ownToken: string;

    const createPayoutRequest = async (
      requestedBy: User, statuses: [state: PayoutRequestState, createdAt: string][],
    ): Promise<PayoutRequest> => {
      const payoutRequest = await PayoutRequest.save(Object.assign(new PayoutRequest(), {
        requestedBy,
        amount: Dinero({ amount: 1000 }),
        bankAccountNumber: 'NL22ABNA0528195913',
        bankAccountName: 'Synthetic Account',
      }));
      for (const [state, createdAt] of statuses) {
        await PayoutRequestStatus.save(Object.assign(new PayoutRequestStatus(), {
          payoutRequest, state, createdAt: new Date(createdAt),
        }));
      }
      return payoutRequest;
    };

    const signOwnToken = (extra: { acceptedToS?: TermsOfServiceStatus, posId?: number } = {}) => ctx.tokenHandler.signToken({
      user: requester,
      roles: ['Own payout request reader'],
      acceptedToS: TermsOfServiceStatus.ACCEPTED,
      ...extra,
    }, 'payout requests');

    const list = (userId: number, token: string, query: object = {}) => request(ctx.app)
      .get(`/users/${userId}/payout-requests`)
      .query(query)
      .set('Authorization', `Bearer ${token}`);

    const ids = (res: { body: PaginatedBasePayoutRequestResponse }): number[] => res.body.records.map((r) => r.id);

    beforeAll(async () => {
      await new RbacSeeder().seed([{
        name: 'Own payout request reader',
        permissions: { PayoutRequest: { get: { own: new Set(['*']) } } },
        assignmentCheck: async () => true,
      }]);
      requester = await (await UserFactory()).get();
      other = await (await UserFactory()).get();
      ownToken = await signOwnToken();

      denied = await createPayoutRequest(requester, [
        [PayoutRequestState.CREATED, '2024-01-01T12:00:00.000Z'],
        [PayoutRequestState.DENIED, '2024-01-09T12:00:00.000Z'],
      ]);
      waiting = await createPayoutRequest(requester, [
        [PayoutRequestState.CREATED, '2024-01-03T12:00:00.000Z'],
      ]);
      approved = await createPayoutRequest(requester, [
        [PayoutRequestState.CREATED, '2024-01-04T12:00:00.000Z'],
        [PayoutRequestState.APPROVED, '2024-01-05T12:00:00.000Z'],
      ]);
      othersRequest = await createPayoutRequest(other, [
        [PayoutRequestState.CREATED, '2024-01-06T12:00:00.000Z'],
      ]);
    });

    // The users stay, because later tests take the user count plus one as an unknown id.
    afterAll(async () => {
      const requestIds = [denied, waiting, approved, othersRequest].map((r) => r.id);
      await PayoutRequestStatus.delete({ payoutRequest: { id: In(requestIds) } });
      await PayoutRequest.delete({ id: In(requestIds) });
    });

    it('should return only the own payout requests, the last status change first', async () => {
      const res = await list(requester.id, ownToken);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBasePayoutRequestResponse', res.body, false, true,
      ).valid).to.be.true;
      expect(ids(res)).to.deep.equal([denied.id, approved.id, waiting.id]);
      expect(res.body._pagination.count).to.equal(3);
    });
    it('should return an HTTP 403 for someone else without the all grant', async () => {
      const res = await list(other.id, ownToken);
      expect(res.status).to.equal(403);
    });
    it('should return the payout requests of someone else with the all grant', async () => {
      const res = await list(other.id, ctx.adminToken);
      expect(res.status).to.equal(200);
      expect(ids(res)).to.deep.equal([othersRequest.id]);
    });
    it('should return the payout requests of a deleted user with the all grant', async () => {
      await User.update(other.id, { deleted: true });
      try {
        const res = await list(other.id, ctx.adminToken);
        expect(res.status).to.equal(200);
        expect(ids(res)).to.deep.equal([othersRequest.id]);
      } finally {
        await User.update(other.id, { deleted: false });
      }
    });
    it('should return an HTTP 404 for an unknown user', async () => {
      const res = await list((await User.count()) + 1000, ctx.adminToken);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
    });
    it('should return an HTTP 403 for an unknown user without the all grant', async () => {
      const res = await list((await User.count()) + 1000, ownToken);
      expect(res.status).to.equal(403);
    });
    it('should filter on the current status', async () => {
      const single = await list(requester.id, ownToken, { status: PayoutRequestState.CREATED });
      expect(single.status).to.equal(200);
      expect(ids(single)).to.deep.equal([waiting.id]);
      expect(single.body._pagination.count).to.equal(1);

      const several = await list(requester.id, ownToken, {
        status: [PayoutRequestState.CREATED, PayoutRequestState.DENIED],
      });
      expect(several.status).to.equal(200);
      expect(ids(several)).to.deep.equal([denied.id, waiting.id]);
    });
    it('should return an HTTP 400 for an invalid status', async () => {
      const res = await list(requester.id, ownToken, { status: [PayoutRequestState.CREATED, 'PAID'] });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should adhere to pagination', async () => {
      const res = await list(requester.id, ownToken, { take: 1, skip: 1 });
      expect(res.status).to.equal(200);
      expect(ids(res)).to.deep.equal([approved.id]);
      expect(res.body._pagination).to.deep.equal({ take: 1, skip: 1, count: 3 });
    });
    it('should return an HTTP 400 for invalid pagination', async () => {
      const res = await list(requester.id, ownToken, { take: 'many' });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should ignore requestedById in the query', async () => {
      for (const requestedById of [other.id, [requester.id, other.id], 'not-a-number']) {
        const res = await list(requester.id, ownToken, { requestedById });
        expect(res.status).to.equal(200);
        expect(ids(res)).to.deep.equal([denied.id, approved.id, waiting.id]);
      }
    });
    it('should only return the own list before the terms are accepted, also with the all grant', async () => {
      const { NOT_ACCEPTED } = TermsOfServiceStatus;
      const own = await list(requester.id, await signOwnToken({ acceptedToS: NOT_ACCEPTED }));
      expect(own.status).to.equal(200);
      expect(ids(own)).to.deep.equal([denied.id, approved.id, waiting.id]);

      const admin = await User.findOneByOrFail({ type: UserType.LOCAL_ADMIN, deleted: false });
      const token = await ctx.tokenHandler.signToken({ ...await tokenFor(admin), acceptedToS: NOT_ACCEPTED }, 'not accepted');
      const refused = await list(requester.id, token);
      expect(refused.status).to.equal(403);
      expect(refused.body.code).to.equal('TOS_NOT_ACCEPTED');
      const unknown = await list((await User.count()) + 1000, token);
      expect({ status: unknown.status, body: unknown.body }).to.deep.equal({ status: refused.status, body: refused.body });
    });
    it('should reject a lesser token for the own account', async () => {
      const res = await list(requester.id, await signOwnToken({ posId: 1 }));
      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');
    });
  });

  describe('GET /users/:id/financial-mutations', () => {
    describe('organ permissions', () => {
      beforeAll(async () => {
        await new RbacSeeder().seed(['Transfer', 'Transaction'].map((entity) => ({
          name: `Organ ${entity} reader`,
          permissions: { [entity]: { get: { organ: new Set(['*']) } } },
          assignmentCheck: async () => true,
        })));
      });

      it.each([
        { roles: [], status: 403 },
        { roles: ['Organ Transfer reader'], status: 403 },
        { roles: ['Organ Transaction reader'], status: 403 },
        { roles: ['Organ Transfer reader', 'Organ Transaction reader'], status: 200 },
      ])('should return $status with organ roles $roles', async ({ roles, status }) => {
        const { user } = await ctx.tokenHandler.verifyToken(ctx.userToken);
        const token = await ctx.tokenHandler.signToken({
          user, organs: [ctx.organ], roles: ['User', ...roles],
        }, '1');
        const res = await request(ctx.app)
          .get(`/users/${ctx.organ.id}/financial-mutations`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).to.equal(status);
      });
    });

    it('should return correct model', async () => {
      const user = ctx.users[0];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/financial-mutations`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedFinancialMutationResponse',
        res.body,
        false,
        false,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 with only mutations after a certain date', async () => {
      const user = ctx.transactions[0].subTransactions[0].to;
      const transaction = ctx.transactions.filter((t) => t.subTransactions.some((s) => s.to.id === user.id))[2];
      const fromDate = transaction.createdAt;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/financial-mutations?fromDate=${fromDate.toISOString()}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions
        .filter((t) => (t.from.id === user.id || t.createdBy.id === user.id || t.subTransactions.some((s) => s.to.id === user.id))
          && t.createdAt >= fromDate);
      expect(actualTransactions.length).to.be.at.least(1);
      const actualTransfers = ctx.transfers
        .filter((t) => (t.from?.id === user.id || t.to?.id === user.id)
          && t.createdAt >= fromDate);
      expect(actualTransfers.length).to.be.at.least(1);

      const body = res.body as PaginatedFinancialMutationResponse;
      expect(body.records.filter((r) => r.type === 'transfer')).to.be.lengthOf(actualTransfers.length);
      expect(body.records.filter((r) => r.type === 'transaction')).to.be.lengthOf(actualTransactions.length);
      body.records.forEach((t) => {
        expect(new Date(t.mutation.createdAt)).to.be.greaterThanOrEqual(fromDate);
      });
    });
    it('should return an HTTP 200 with only mutations before a certain date', async () => {
      const user = ctx.transactions[0].from;
      const transaction = ctx.transactions.filter((t) => t.subTransactions.some((s) => s.to.id === user.id))[0];
      const tillDate = transaction.createdAt;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/financial-mutations?tillDate=${tillDate.toISOString()}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions
        .filter((t) => (t.from.id === user.id || t.createdBy.id === user.id || t.subTransactions.some((s) => s.to.id === user.id))
          && t.createdAt < tillDate);
      expect(actualTransactions.length).to.be.at.least(1);
      const actualTransfers = ctx.transfers
        .filter((t) => (t.from?.id === user.id || t.to?.id === user.id)
          && t.createdAt < tillDate);
      expect(actualTransfers.length).to.be.at.least(1);

      const body = res.body as PaginatedFinancialMutationResponse;
      expect(body.records.filter((r) => r.type === 'transfer')).to.be.lengthOf(actualTransfers.length);
      expect(body.records.filter((r) => r.type === 'transaction')).to.be.lengthOf(actualTransactions.length);
      body.records.forEach((t) => {
        expect(new Date(t.mutation.createdAt)).to.be.lessThanOrEqual(tillDate);
      });
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const user = ctx.users[0];
      const res = await request(ctx.app)
        .get(`/users/${user.id}/financial-mutations`)
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const userTransactions = ctx.transactions.filter(
        (t) => t.from.id === user.id || t.createdBy.id === user.id,
      );
      const userTransfers = ctx.transfers.filter(
        (t) => t.from?.id === user.id || t.to?.id === user.id,
      );

      const mutations = res.body.records as FinancialMutationResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(userTransactions.length + userTransfers.length);
      expect(mutations.length).to.be.at.most(take);
    });
    describe('kind filter', () => {
      const get = (userId: number, query: string) => request(ctx.app)
        .get(`/users/${userId}/financial-mutations?${query}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      it('should only return transactions for kind=transaction', async () => {
        const user = ctx.users[0];
        const [, expected] = await new TransactionService().getTransactions({}, {}, user);
        expect(expected).to.be.greaterThan(0);

        const res = await get(user.id, 'kind=transaction&take=1000');
        expect(res.status).to.equal(200);
        const body = res.body as PaginatedFinancialMutationResponse;
        expect(body._pagination.count).to.equal(expected);
        expect(body.records).to.have.lengthOf(expected);
        body.records.forEach((r) => expect(r.type).to.equal('transaction'));
      });

      it('should only return transfers of one category', async () => {
        const user = ctx.users[0];
        const [, expected] = await new TransferService()
          .getTransfers({ category: TransferCategory.MANUAL_CREATION }, {}, user);
        expect(expected).to.be.greaterThan(0);

        const res = await get(user.id, 'kind=manualCreation&take=1000');
        expect(res.status).to.equal(200);
        const body = res.body as PaginatedFinancialMutationResponse;
        expect(body._pagination.count).to.equal(expected);
        body.records.forEach((r) => {
          expect(r.type).to.equal('transfer');
          expect((r.mutation as TransferResponse).from).to.be.undefined;
        });
      });

      it('should accept a repeated kind parameter', async () => {
        const user = ctx.users[0];
        const [, transactions] = await new TransactionService().getTransactions({}, {}, user);
        const [, transfers] = await new TransferService().getTransfers({
          category: [TransferCategory.MANUAL_CREATION, TransferCategory.MANUAL_DELETION],
        }, {}, user);

        const res = await get(user.id, 'kind=transaction&kind=manualCreation&kind=manualDeletion&take=1000');
        expect(res.status).to.equal(200);
        expect(res.body._pagination.count).to.equal(transactions + transfers);
        expect(ctx.specification.validateModel('PaginatedFinancialMutationResponse', res.body, false, false).valid)
          .to.be.true;
      });

      it('should count only filtered mutations when paginating', async () => {
        const user = ctx.users[0];
        const all = await get(user.id, 'kind=transfer&take=1000');
        const page = await get(user.id, 'kind=transfer&take=2&skip=1');
        expect(page.status).to.equal(200);
        expect(page.body._pagination.count).to.equal(all.body._pagination.count);
        expect(all.body._pagination.count).to.be.greaterThan(3);
        expect(page.body.records.map((r: FinancialMutationResponse) => r.mutation.id))
          .to.deep.equal(all.body.records.slice(1, 3).map((r: FinancialMutationResponse) => r.mutation.id));
      });

      it.each([
        'kind=purchase',
        'kind=transaction&kind=purchase',
        'kind=',
      ])('should return 400 for an invalid kind (%s)', async (query) => {
        const res = await get(ctx.users[0].id, query);
        expect(res.status).to.equal(400);
      });
    });
    describe('cursor', () => {
      const get = (userId: number, query: Record<string, unknown>) => request(ctx.app)
        .get(`/users/${userId}/financial-mutations`)
        .query(query)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const ids = (body: PaginatedFinancialMutationResponse) => body.records.map((r) => `${r.type}:${r.mutation.id}`);

      it('should return the page after the cursor', async () => {
        const user = ctx.users[0];
        const all = await get(user.id, { take: 1000 });
        const first = await get(user.id, { take: 2 });
        expect(first.status).to.equal(200);
        expect(first.body._pagination.nextCursor).to.be.a('string');

        const next = await get(user.id, { take: 2, cursor: first.body._pagination.nextCursor });
        expect(next.status).to.equal(200);
        expect(ids(next.body)).to.deep.equal(ids(all.body).slice(2, 4));
        expect(next.body._pagination.count).to.equal(all.body._pagination.count);
        expect(all.body._pagination.nextCursor).to.be.null;
        expect(ctx.specification.validateModel('PaginatedFinancialMutationResponse', next.body, false, false).valid)
          .to.be.true;
      });

      it.each([
        { cursor: 'abc' },
        { cursor: encodeFinancialMutationCursor({ type: 'transfer', id: 999999 }) },
        { cursor: encodeFinancialMutationCursor({ type: 'transfer', id: 1 }), skip: 0 },
      ])('should return 400 for $cursor with skip $skip', async (query) => {
        const res = await get(ctx.users[0].id, query);
        expect(res.status).to.equal(400);
      });
    });
    it('should allow reading financial mutations for a deleted user', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}/financial-mutations`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.records).to.be.an('array');
    });
  });

  describe('POST /users/accept-tos', () => {
    let userNotAccepted: User;
    let userNotAcceptedToken: string;
    let userNotRequired: User;
    let userNotRequiredToken: string;
    let currentVersion: string;
    let body: AcceptTosRequest;

    beforeAll(async () => {
      currentVersion = await TermsOfServiceService.getCurrentVersion();
      body = {
        extensiveDataProcessing: true,
        version: currentVersion,
      };

      userNotAccepted = await (await UserFactory({
        firstName: 'TestUser1',
        lastName: 'TestUser1',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
      } as User)).get();
      userNotRequired = await (await UserFactory({
        firstName: 'TestUser2',
        lastName: 'TestUser2',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User)).get();
      ctx.users.push(userNotAccepted, userNotRequired);

      userNotAcceptedToken = await signTokenFor(userNotAccepted, ctx.tokenHandler);
      userNotRequiredToken = await signTokenFor(userNotRequired, ctx.tokenHandler);
    });

    it('should correctly accept ToS if not accepted', async () => {
      let user = await User.findOne({ where: { id: userNotAccepted.id } });
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.NOT_ACCEPTED);

      const res = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${userNotAcceptedToken}`)
        .send(body);
      expect(res.status).to.equal(204);

      user = await User.findOne({ where: { id: userNotAccepted.id } });
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.ACCEPTED);
      expect(user.extensiveDataProcessing).to.equal(true);

      const acceptance = await TermsOfServiceAcceptance.findOne({
        where: { userId: user.id, versionNumber: currentVersion },
      });
      expect(acceptance).to.not.be.null;
    });
    it('should correctly accept ToS if not required', async () => {
      let user = await User.findOne({ where: { id: userNotRequired.id } });
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.NOT_REQUIRED);

      const res = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${userNotRequiredToken}`)
        .send({
          ...body,
          extensiveDataProcessing: false,
        } as AcceptTosRequest);
      expect(res.status).to.equal(204);

      user = await User.findOne({ where: { id: userNotRequired.id } });
      expect(user.extensiveDataProcessing).to.equal(false);

      const acceptance = await TermsOfServiceAcceptance.findOne({
        where: { userId: user.id, versionNumber: currentVersion },
      });
      expect(acceptance).to.not.be.null;
    });
    it('should record the acceptance in the audit log and write none for other results', async () => {
      const user = await User.save(Object.assign(new User(), {
        firstName: 'AuditTos',
        lastName: 'User',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
      } as User));
      const token = await signTokenFor(user, ctx.tokenHandler);
      const res = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${token}`)
        .send(body);
      expect(res.status).to.equal(204);

      const filter = {
        action: AuditAction.USER_ACCEPT_TOS,
        entityType: AuditEntityType.USER,
        entityId: String(user.id),
      };
      const entries = await AuditLogEntry.find({ where: filter });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(user.id);
      expect(entries[0].changes).to.deep.equal({
        version: currentVersion,
        extensiveDataProcessing: true,
      });

      const duplicate = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${token}`)
        .send(body);
      expect(duplicate.status).to.equal(409);
      const outdated = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${token}`)
        .send({ ...body, version: '0.1' });
      expect(outdated.status).to.equal(409);
      expect(await AuditLogEntry.count({ where: filter })).to.equal(1);
    });
    it('should return 409 PAYOUT_REQUEST_OPEN while a payout request that closes the account waits', async () => {
      const user = await User.save({
        firstName: 'Declines', lastName: 'Tos', type: UserType.MEMBER, active: true, tosRequired: true,
      } as User);
      await generateBalance(1250, user.id);
      const { id } = await new PayoutRequestService().createPayoutRequest({
        forId: user.id, bankAccountName: 'Synthetic Account', bankAccountNumber: 'NL22ABNA0528195913', closeAccount: true,
      }, user);
      const token = await ctx.tokenHandler.signToken({
        ...await tokenFor(user), acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
      }, 'not accepted');
      const accept = () => request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${token}`)
        .send(body);

      const refused = await accept();
      expect(refused.status).to.equal(409);
      expect(refused.body.code).to.equal('PAYOUT_REQUEST_OPEN');
      expect(ctx.specification.validateModel('AcceptTosErrorResponse', refused.body, false, true).valid).to.be.true;

      await new PayoutRequestService().updateStatus(id, PayoutRequestState.CANCELLED, user);
      expect((await accept()).status).to.equal(204);
    });
    it('should return 409 if ToS version already accepted', async () => {
      const { id } = ctx.users[0];

      const user = await User.findOne({ where: { id } });
      expect(await new TermsOfServiceService().getUserTosStatus(user)).to.equal(TermsOfServiceStatus.ACCEPTED);

      const res = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(body);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'ALREADY_ACCEPTED',
        message: 'User already accepted this ToS version.',
      });
    });
    it('should return 409 if version is not the current version', async () => {
      const res = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({
          ...body,
          version: '0.1',
        } as AcceptTosRequest);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'NOT_CURRENT_VERSION',
        message: 'Given version is not the current Terms of Service version.',
      });
    });
    it('should return 400 if version is missing', async () => {
      const res = await request(ctx.app)
        .post('/users/accept-tos')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ extensiveDataProcessing: true });
      expect(res.status).to.equal(400);
    });
    it('should return 404 with USER_NOT_FOUND when user does not exist', async () => {
      const stub = sinon.stub(UserService.prototype, 'acceptToS').resolves(AcceptTosResult.USER_NOT_FOUND);
      try {
        const res = await request(ctx.app)
          .post('/users/accept-tos')
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .send(body);
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        });
      } finally {
        stub.restore();
      }
    });
    it('should return 500 with INTERNAL_SERVER_ERROR on unexpected service error', async () => {
      const stub = sinon.stub(UserService.prototype, 'acceptToS').rejects(new Error('Database error'));
      try {
        const res = await request(ctx.app)
          .post('/users/accept-tos')
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .send(body);
        expect(res.status).to.equal(500);
        expect(res.body).to.deep.equal({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error.',
        });
      } finally {
        stub.restore();
      }
    });
  });

  describe('GET /users/{id}/tos', () => {
    it('should return own TOS status and acceptance history', async () => {
      const currentVersion = await TermsOfServiceService.getCurrentVersion();
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/tos`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);

      const body = res.body as UserTosResponse;
      expect(body.status).to.equal(TermsOfServiceStatus.ACCEPTED);
      expect(body.currentVersion).to.equal(currentVersion);
      expect(body.acceptances.map((a) => a.versionNumber)).to.include(currentVersion);
      body.acceptances.forEach((a) => {
        expect(new Date(a.acceptedAt).getTime()).to.not.be.NaN;
      });
    });
    it('should return TOS status of another user if admin', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[1].id}/tos`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as UserTosResponse).status).to.equal(TermsOfServiceStatus.ACCEPTED);
    });
    it('should return 403 when getting TOS status of another user if not admin', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[1].id}/tos`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return TOS status and acceptance history of a deleted user if admin', async () => {
      const currentVersion = await TermsOfServiceService.getCurrentVersion();
      await TermsOfServiceAcceptance.save({
        userId: ctx.deletedUser.id,
        versionNumber: currentVersion,
      });
      try {
        const res = await request(ctx.app)
          .get(`/users/${ctx.deletedUser.id}/tos`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        const body = res.body as UserTosResponse;
        expect(body.status).to.equal(TermsOfServiceStatus.ACCEPTED);
        expect(body.currentVersion).to.equal(currentVersion);
        expect(body.acceptances.map((a) => a.versionNumber)).to.include(currentVersion);
      } finally {
        await TermsOfServiceAcceptance.delete({ userId: ctx.deletedUser.id, versionNumber: currentVersion });
      }
    });
    it('should return 403 when getting TOS status of a deleted user if not admin', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}/tos`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return 404 for a point of sale user', async () => {
      const posUser = await User.findOne({ where: { type: UserType.POINT_OF_SALE } });
      expect(posUser).to.not.be.null;
      const res = await request(ctx.app)
        .get(`/users/${posUser.id}/tos`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return 404 for a non-existent user', async () => {
      const res = await request(ctx.app)
        .get('/users/9999999/tos')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
  });

  describe('GET /users/{id}/authenticators', () => {
    it('should return configured authenticator flags for own account', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'statusCheckNfcUid' });

        const res = await request(ctx.app)
          .get(`/users/${user.id}/authenticators`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(200);
        expect(res.body).to.deep.equal({
          pin: false,
          nfc: true,
          local: false,
          key: false,
          ldap: false,
        });
      });
    });
    it('should return HTTP 403 when querying another user without permission', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[1].id}/authenticators`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 404 for a nonexistent user as admin', async () => {
      const res = await request(ctx.app)
        .get('/users/999999999/authenticators')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return HTTP 200 when admin queries authenticators of a soft-deleted user', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}/authenticators`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({
        pin: false,
        nfc: false,
        local: false,
        key: false,
        ldap: false,
      });
    });
    it('should return HTTP 200 when admin queries authenticators of a point of sale user', async () => {
      const pos = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pos?.user).to.not.be.undefined;
      const posUser = pos.user;
      const authService = new AuthenticationService();
      await authService.setUserAuthenticationHash(posUser, 'pos-key', KeyAuthenticator, ctx.users[6]);
      try {
        const res = await request(ctx.app)
          .get(`/users/${posUser.id}/authenticators`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(res.body).to.deep.equal({
          pin: false,
          nfc: false,
          local: false,
          key: true,
          ldap: false,
        });
      } finally {
        await authService.deleteKeyAuthenticator(posUser.id, ctx.users[6]);
      }
    });
    it('should return HTTP 403 when a non-admin or POS user queries authenticators of a point of sale user', async () => {
      const pos = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pos?.user).to.not.be.undefined;
      const posToken = await signTokenFor(pos.user, ctx.tokenHandler);

      const posRes = await request(ctx.app)
        .get(`/users/${pos.user.id}/authenticators`)
        .set('Authorization', `Bearer ${posToken}`);
      expect(posRes.status).to.equal(403);

      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const res = await request(ctx.app)
          .get(`/users/${pos.user.id}/authenticators`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(403);
      });
    });
  });
  describe('PUT /users/{id}/authenticators/pin', () => {
    it('should return an HTTP 204 if authorized', async () => {
      const notifyStub = sinon.stub(Notifier.getInstance(), 'notify').resolves();
      try {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          const userToken = await signTokenFor(user, ctx.tokenHandler);

          const updatePinRequest: UpdatePinRequest = {
            pin: '1000',
          };
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/pin`)
            .set('Authorization', `Bearer ${userToken}`)
            .send(updatePinRequest);
          expect(res.status).to.equal(204);
          expect(notifyStub.calledOnce).to.be.true;
          expect(notifyStub.firstCall.args[0].type).to.equal(NotificationTypes.ChangedPin);
          expect(notifyStub.firstCall.args[0].userId).to.equal(user.id);
        });
      } finally {
        notifyStub.restore();
      }
    });
    it('should return an 403 if unauthorized', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updatePinRequest: UpdatePinRequest = {
          pin: '1000',
        };
        const res = await request(ctx.app)
          .put(`/users/${ctx.users[0].id}/authenticators/pin`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updatePinRequest);
        expect(res.status).to.equal(403);
      });
    });
    it('should return an 400 if pin is not 4 numbers', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        for (const pin of ['wrong', '-123', '0x1F', '+123', '1e20', ' 123', '123', '12345']) {
          const updatePinRequest: UpdatePinRequest = { pin };
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/pin`)
            .set('Authorization', `Bearer ${userToken}`)
            .send(updatePinRequest);
          expect(res.body.valid, pin).to.be.false;
          expect(res.body.errors[0], pin).to.include(INVALID_PIN().value);
          expect(res.status, pin).to.equal(400);
        }
      });
    });
    it('should return an 404 if the user does not exists', async () => {
      const updatePinRequest: UpdatePinRequest = {
        pin: '1000',
      };
      const res = await request(ctx.app)
        .put(`/users/${(await User.count()) + 1}/authenticators/pin`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updatePinRequest);
      expect(res.status).to.equal(404);
    });
    it('should record setting the PIN without the PIN in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const pin = '7391';
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/pin`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ pin });
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(user.id);
        expect(entry.changes).to.deep.equal({ authenticator: 'pin' });
        expect(JSON.stringify(entry)).to.not.include(pin);
      });
    });
  });
  describe('PUT /users/{id}/authenticators/nfc', () => {
    it('should return an HTTP 204 if authorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest: UpdateNfcRequest = {
          nfcCode: 'correctNfcCode',
        };
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest);
        expect(res.status).to.equal(204);
      });
    });
    it('should return an HTTP 409 if the card is linked to another user', async () => {
      await inUserContext((await UserFactory()).clone(2), async (user: User, holder: User) => {
        const nfcCode = 'otherUserNfcCode';
        await NfcAuthenticator.save({ userId: holder.id, nfcCode });
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'ownOldNfcCode' });

        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${await signTokenFor(user, ctx.tokenHandler)}`)
          .send({ nfcCode });
        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'NFC_ALREADY_IN_USE',
          message: 'NFC card is already linked to another user.',
        });
        expect(await NfcAuthenticator.existsBy({ userId: holder.id, nfcCode })).to.be.true;
        expect(await NfcAuthenticator.existsBy({ userId: user.id, nfcCode: 'ownOldNfcCode' })).to.be.true;
      });
    });
    it('should return an HTTP 204 without an audit entry if the user already has the card', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const nfcCode = 'ownNfcCode';
        await NfcAuthenticator.save({ userId: user.id, nfcCode });

        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${await signTokenFor(user, ctx.tokenHandler)}`)
          .send({ nfcCode });
        expect(res.status).to.equal(204);
        expect(await NfcAuthenticator.existsBy({ userId: user.id, nfcCode })).to.be.true;
        expect(await AuditLogEntry.existsBy({
          action: AuditAction.USER_SET_AUTHENTICATOR,
          entityType: AuditEntityType.USER,
          entityId: String(user.id),
        })).to.be.false;
      });
    });
    it('should return an 200 if updating to a valid nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest1: UpdateNfcRequest = {
          nfcCode: 'correctNfcCode1',
        };
        const res1 = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest1);
        expect(res1.status).to.equal(204);

        const updateNfcRequest2: UpdateNfcRequest = {
          nfcCode: 'correctNfcCode2',
        };
        const res2 = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest2);
        expect(res2.status).to.equal(204);
      });
    });
    it('should return an 400 if empty nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest: UpdateNfcRequest = {
          nfcCode: '',
        };
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest);
        expect(res.body.valid).to.be.false;
        expect(res.body.errors[0]).to.include(ZERO_LENGTH_STRING().value);
        expect(res.status).to.equal(400);
      });
    });
    it('should return an 403 if unauthorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest: UpdateNfcRequest = {
          nfcCode: 'wrongNfcCode',
        };
        const res = await request(ctx.app)
          .put(`/users/${ctx.users[0].id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest);
        expect(res.status).to.equal(403);
      });
    });
    it('should return an 404 if the user does not exists', async () => {
      const updateNfcRequest: UpdateNfcRequest = {
        nfcCode: 'validNfcRequest',
      };
      const res = await request(ctx.app)
        .put(`/users/${(await User.count()) + 1}/authenticators/nfc`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateNfcRequest);
      expect(res.status).to.equal(404);
    });
    it('should record setting the NFC code without the code in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const nfcCode = 'audit-nfc-secret-4821';
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ nfcCode });
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(user.id);
        expect(entry.changes).to.deep.equal({ authenticator: 'nfc' });
        expect(JSON.stringify(entry)).to.not.include(nfcCode);
      });
    });
  });
  describe('DELETE /users/{id}/authenticators/nfc', () => {
    it('should return an HTTP 204 if authorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest: UpdateNfcRequest = {
          nfcCode: 'toBeDeletedNfcRequest',
        };
        await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(204);
      });
    });
    it('should return an 404 if the user does not exists', async () => {
      const res = await request(ctx.app)
        .delete(`/users/${(await User.count()) + 1}/authenticators/nfc`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if user has no nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(403);
      });
    });
    it('should return an HTTP 204 when a member unlinks their own nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        expect(user.type).to.equal(UserType.MEMBER);
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'memberOwnNfc' });
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(204);
        expect(await NfcAuthenticator.count({ where: { userId: user.id } })).to.equal(0);
      });
    });
    it('should return an HTTP 403 when a user unlinks the nfc of another user', async () => {
      await inUserContext((await UserFactory()).clone(2), async (user: User, other: User) => {
        await NfcAuthenticator.save({ userId: other.id, nfcCode: 'otherUsersNfc' });
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .delete(`/users/${other.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(403);
        expect(await NfcAuthenticator.count({ where: { userId: other.id } })).to.equal(1);
      });
    });
    it('should allow an admin to unlink nfc from a soft-deleted user', async () => {
      const deleted = await User.save(Object.assign(new User(), {
        firstName: 'DeletedNfc',
        lastName: 'User',
        type: UserType.MEMBER,
        active: false,
        deleted: true,
        tosRequired: false,
      } as User));
      await NfcAuthenticator.save({ userId: deleted.id, nfcCode: 'legacyDeletedUserNfc' });

      const res = await request(ctx.app)
        .delete(`/users/${deleted.id}/authenticators/nfc`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(await NfcAuthenticator.count({ where: { userId: deleted.id } })).to.equal(0);
    });
    it('should return an HTTP 403 when a point of sale unlinks a user nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'posTargetNfc' });

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${ctx.posToken}`);
        expect(res.status).to.equal(403);
        expect(await NfcAuthenticator.count({ where: { userId: user.id } })).to.equal(1);
      });
    });
    it('should return an HTTP 204 when an admin unlinks a user nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'adminTargetNfc' });

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(204);
        expect(await NfcAuthenticator.count({ where: { userId: user.id } })).to.equal(0);
      });
    });
    it('should record deleting the NFC code in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'audit-nfc-delete' });
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_DELETE_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(user.id);
        expect(entry.changes).to.deep.equal({ authenticator: 'nfc' });
      });
    });
  });
  describe('DELETE /users/{id}/authenticators/nfc', () => {
    it('should return an HTTP 204 if authorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest: UpdateNfcRequest = {
          nfcCode: 'toBeDeletedNfcRequest',
        };
        await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(204);
      });
    });
    it('should return an 404 if the user does not exists', async () => {
      const res = await request(ctx.app)
        .delete(`/users/${(await User.count()) + 1}/authenticators/nfc`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if user has no nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(403);
      });
    });
  });
  describe('PUT /users/{id}/authenticators/local', () => {
    it('should return an HTTP 200 if authorized', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const updateNfcRequest: UpdateNfcRequest = {
          nfcCode: 'toBeDeletedNfcRequest',
        };
        await request(ctx.app)
          .put(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(updateNfcRequest);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(204);
      });
    });
    it('should return an 404 if the user does not exists', async () => {
      const res = await request(ctx.app)
        .delete(`/users/${(await User.count()) + 1}/authenticators/nfc`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if user has no nfc', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/nfc`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(403);
      });
    });
  });
  describe('PUT /users/{id}/authenticators/local', () => {
    it('should return an HTTP 204 if authorized', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        user.type = UserType.LOCAL_USER;
        await user.save();
        // Use adminToken — production MEMBER users don't have Authenticator.update.own(password)
        // (only LOCAL_USER via "Local User" role has password update)
        const updateLocalRequest: UpdateLocalRequest = {
          password: 'P4ssword1!@',
        };
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/local`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(updateLocalRequest);
        expect(res.status).to.equal(204);
      });
    });
    it('should record setting the local password without the password in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        user.type = UserType.LOCAL_USER;
        await user.save();
        const password = 'Aud1tS3cret!@';
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/local`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ password });
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.users[6].id);
        expect(entry.changes).to.deep.equal({ authenticator: 'local' });
        expect(JSON.stringify(entry)).to.not.include(password);
      });
    });
    it('should return an HTTP 400 when target user is not a local user type', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        expect(user.type).to.equal(UserType.MEMBER);
        const res = await request(ctx.app)
          .put(`/users/${user.id}/authenticators/local`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ password: 'P4ssword1!@' });
        expect(res.status).to.equal(400);
        expect(res.body).to.deep.equal({
          code: 'INVALID_USER_TYPE',
          message: 'Local password can only be set for local user accounts.',
        });
      });
    });
    it('should return an HTTP 400 if the password is weak', async () => {
      const updateLocalRequest: UpdateLocalRequest = {
        password: 'weak',
      };
      const res = await request(ctx.app)
        .put(`/users/${ctx.users[6].id}/authenticators/local`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateLocalRequest);
      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 404 if user does not exists', async () => {
      const updateLocalRequest: UpdateLocalRequest = {
        password: 'P4ssword1!@',
      };
      const res = await request(ctx.app)
        .put(`/users/${(await User.count() + 1)}/authenticators/local`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateLocalRequest);
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if unauthorized', async () => {
      const updateLocalRequest: UpdateLocalRequest = {
        password: 'P4ssword1!@',
      };
      const res = await request(ctx.app)
        .put(`/users/${ctx.users[6].id}/authenticators/local`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(updateLocalRequest);
      expect(res.status).to.equal(403);
    });
    describe('changing your own password', () => {
      const currentPassword = 'Curr3ntPassword!@';
      const newPassword = 'N3wPassword!@';

      async function asLocalUserWithPassword(
        password: string | undefined,
        fn: (user: User, token: string) => Promise<void>,
      ) {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          user.type = UserType.LOCAL_USER;
          await user.save();
          if (password) {
            await new AuthenticationService().setUserAuthenticationHash(user, password, LocalAuthenticator, ctx.users[0]);
          }
          await fn(user, await signTokenFor(user, ctx.tokenHandler));
        });
      }

      async function storedPasswordMatches(user: User, password: string): Promise<boolean> {
        const auth = await LocalAuthenticator.findOne({ where: { userId: user.id } });
        return new AuthenticationService().compareHash(password, auth.hash);
      }

      it('should return an HTTP 204 and change the password when the current password is correct', async () => {
        await asLocalUserWithPassword(currentPassword, async (user, token) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${token}`)
            .send({ password: newPassword, currentPassword } as UpdateLocalRequest);
          expect(res.status).to.equal(204);
          expect(await storedPasswordMatches(user, newPassword)).to.be.true;
        });
      });
      it('should return an HTTP 403 when the current password is missing', async () => {
        await asLocalUserWithPassword(currentPassword, async (user, token) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${token}`)
            .send({ password: newPassword } as UpdateLocalRequest);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'CURRENT_PASSWORD_REQUIRED',
            message: 'The current password is required to change your password.',
          });
          expect(await storedPasswordMatches(user, currentPassword)).to.be.true;
        });
      });
      it('should return an HTTP 403 when the current password is empty', async () => {
        await asLocalUserWithPassword(currentPassword, async (user, token) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${token}`)
            .send({ password: newPassword, currentPassword: '' } as UpdateLocalRequest);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'CURRENT_PASSWORD_REQUIRED',
            message: 'The current password is required to change your password.',
          });
          expect(await storedPasswordMatches(user, currentPassword)).to.be.true;
        });
      });
      it('should return an HTTP 400 when currentPassword is not a string', async () => {
        await asLocalUserWithPassword(currentPassword, async (user, token) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${token}`)
            .send({ password: newPassword, currentPassword: 12345 });
          expect(res.status).to.equal(400);
          expect(await storedPasswordMatches(user, currentPassword)).to.be.true;
        });
      });
      it('should return an HTTP 403 when the current password is wrong', async () => {
        await asLocalUserWithPassword(currentPassword, async (user, token) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${token}`)
            .send({ password: newPassword, currentPassword: 'Wr0ngPassword!@' } as UpdateLocalRequest);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'INVALID_CURRENT_PASSWORD',
            message: 'The current password is incorrect.',
          });
          expect(await storedPasswordMatches(user, currentPassword)).to.be.true;
        });
      });
      it('should still require the current password when a local admin changes their own password', async () => {
        await inUserContext(await (await UserFactory()).clone(1), async (admin: User) => {
          admin.type = UserType.LOCAL_ADMIN;
          await admin.save();
          await new AuthenticationService().setUserAuthenticationHash(admin, currentPassword, LocalAuthenticator, ctx.users[0]);
          const ownAdminToken = await signTokenFor(admin, ctx.tokenHandler);

          const res = await request(ctx.app)
            .put(`/users/${admin.id}/authenticators/local`)
            .set('Authorization', `Bearer ${ownAdminToken}`)
            .send({ password: newPassword } as UpdateLocalRequest);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'CURRENT_PASSWORD_REQUIRED',
            message: 'The current password is required to change your password.',
          });
          expect(await storedPasswordMatches(admin, currentPassword)).to.be.true;
        });
      });
      it('should return an HTTP 204 without a current password when none is set yet', async () => {
        await asLocalUserWithPassword(undefined, async (user, token) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${token}`)
            .send({ password: newPassword } as UpdateLocalRequest);
          expect(res.status).to.equal(204);
          expect(await storedPasswordMatches(user, newPassword)).to.be.true;
        });
      });
      it('should not ask an admin for the current password of another user', async () => {
        await asLocalUserWithPassword(currentPassword, async (user) => {
          const res = await request(ctx.app)
            .put(`/users/${user.id}/authenticators/local`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ password: newPassword } as UpdateLocalRequest);
          expect(res.status).to.equal(204);
          expect(await storedPasswordMatches(user, newPassword)).to.be.true;
        });
      });
    });
  });
  describe('POST /users/{id}/authenticators/key', () => {
    it('should return an HTTP 200 if authorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // Use adminToken — no production non-admin role has Authenticator.update.own(key)
        const res = await request(ctx.app)
          .post(`/users/${user.id}/authenticators/key`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(201);
        expect(ctx.specification.validateModel(
          'UpdateKeyResponse',
          res.body,
          false,
          true,
        ).valid).to.be.true;
      });
    });
    it('should record setting the API key without the key in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const res = await request(ctx.app)
          .post(`/users/${user.id}/authenticators/key`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(201);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.users[6].id);
        expect(entry.changes).to.deep.equal({ authenticator: 'key' });
        expect(JSON.stringify(entry)).to.not.include(res.body.key);
      });
    });
    it('should return an 403 if unauthorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .post(`/users/${ctx.users[0].id}/authenticators/key`)
          .set('Authorization', `Bearer ${userToken}`)
          .send();
        expect(res.status).to.equal(403);
      });
    });
    it('should return an 404 if the user does not exists', async () => {

      const res = await request(ctx.app)
        .post(`/users/${(await User.count()) + 1}/authenticators/key`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 200 for a point of sale user', async () => {
      const pos = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pos?.user).to.not.be.undefined;
      const posUser = pos.user;
      const authService = new AuthenticationService();
      try {
        const res = await request(ctx.app)
          .post(`/users/${posUser.id}/authenticators/key`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(201);
        expect(res.body.key).to.be.a('string').and.not.be.empty;
        expect(await authService.getKeyAuthenticator(posUser.id)).to.not.be.null;
      } finally {
        await authService.deleteKeyAuthenticator(posUser.id, ctx.users[6]);
      }
    });
    it('should return HTTP 404 when minting a key for a soft-deleted point of sale', async () => {
      const deletedPos = await PointOfSale.findOne({
        where: { deletedAt: Not(IsNull()) },
        withDeleted: true,
        relations: { user: true },
      });
      expect(deletedPos?.user).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/users/${deletedPos.user.id}/authenticators/key`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
    });
    it('should return HTTP 403 when a non-admin or POS user tries to mint a POS key', async () => {
      const pos = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pos?.user).to.not.be.undefined;
      const posToken = await signTokenFor(pos.user, ctx.tokenHandler);

      const posRes = await request(ctx.app)
        .post(`/users/${pos.user.id}/authenticators/key`)
        .set('Authorization', `Bearer ${posToken}`)
        .send();
      expect(posRes.status).to.equal(403);

      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const res = await request(ctx.app)
          .post(`/users/${pos.user.id}/authenticators/key`)
          .set('Authorization', `Bearer ${userToken}`)
          .send();
        expect(res.status).to.equal(403);
      });
    });
  });
  describe('DELETE /users/{id}/authenticators/key', () => {
    it('should return an HTTP 204 if authorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // Use adminToken — no production non-admin role has Authenticator.update.own(key)
        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/key`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(204);
      });
    });
    it('should record deleting the API key in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        await new AuthenticationService().setUserAuthenticationHash(
          user, 'audit-key-secret', KeyAuthenticator, ctx.users[6],
        );
        const res = await request(ctx.app)
          .delete(`/users/${user.id}/authenticators/key`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_DELETE_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.users[6].id);
        expect(entry.changes).to.deep.equal({ authenticator: 'key' });
      });
    });
    it('should return an 403 if unauthorized', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .delete(`/users/${ctx.users[0].id}/authenticators/key`)
          .set('Authorization', `Bearer ${userToken}`)
          .send();
        expect(res.status).to.equal(403);
      });
    });
    it('should return an 404 if the user does not exists', async () => {

      const res = await request(ctx.app)
        .delete(`/users/${(await User.count()) + 1}/authenticators/key`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 204 for a point of sale user', async () => {
      const pos = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pos?.user).to.not.be.undefined;
      const posUser = pos.user;
      const authService = new AuthenticationService();
      await authService.setUserAuthenticationHash(posUser, 'pos-key', KeyAuthenticator, ctx.users[6]);
      const res = await request(ctx.app)
        .delete(`/users/${posUser.id}/authenticators/key`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();
      expect(res.status).to.equal(204);
      expect(await authService.getKeyAuthenticator(posUser.id)).to.be.null;
    });
    it('should return HTTP 403 when a non-admin or POS user tries to delete a POS key', async () => {
      const pos = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pos?.user).to.not.be.undefined;
      const posToken = await signTokenFor(pos.user, ctx.tokenHandler);

      const posRes = await request(ctx.app)
        .delete(`/users/${pos.user.id}/authenticators/key`)
        .set('Authorization', `Bearer ${posToken}`)
        .send();
      expect(posRes.status).to.equal(403);

      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const res = await request(ctx.app)
          .delete(`/users/${pos.user.id}/authenticators/key`)
          .set('Authorization', `Bearer ${userToken}`)
          .send();
        expect(res.status).to.equal(403);
      });
    });
  });

  describe('GET /users/{id}/roles', () => {
    it('should return correct model', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .get(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${userToken}`);

        expect((res.body as RoleResponse[]).map((r) => r.name)).to.deep.equalInAnyOrder(['User', 'Buyer', 'AuthorizedBuyer']);
        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'Array.<RoleResponse.model>',
          res.body,
          false,
          true,
        ).valid).to.be.true;
      });
    });
    it('should return an HTTP 200 and the users roles', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .get(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${userToken}`);

        expect((res.body as RoleResponse[]).map((r) => r.name)).to.deep.equalInAnyOrder(['User', 'Buyer', 'AuthorizedBuyer']);
        expect(res.status).to.equal(200);
      });
    });
    it('should return an HTTP 404 if user does not exist', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await ctx.tokenHandler.signToken({ user, roles: ['User', 'Super admin'] }, '1');

        const res = await request(ctx.app)
          .get('/users/0/roles')
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(404);
      });
    });
    it('should return an HTTP 403 if insufficient rights', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);

        const res = await request(ctx.app)
          .get(`/users/${ctx.users[0].id}/roles`)
          .set('Authorization', `Bearer ${userToken}`);
        expect(res.status).to.equal(403);
      });
    });
    it('should return an HTTP 200 when admin requests roles of a soft-deleted user', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}/roles`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body).to.be.an('array');
    });
  });
  describe('GET /users/{id}/deposits', () => {
    it('should return all processing deposits', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/deposits`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);

      res.body.forEach((b: StripeDepositResponse) => {
        const validation = ctx.specification.validateModel(
          'StripeDepositResponse',
          b,
          false,
          false,
        );
        expect(validation.valid).to.be.true;
      });
    });
    it('should return 404 if user does not exist', async () => {
      const res = await request(ctx.app)
        .get('/users/999999999/deposits')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'Unknown user ID.',
      });
    });
  });
  describe('getAttributes function', () => {
    it('should return all defined properties', async () => {
      const update: UpdateUserRequest = {
        ofAge: true,
        email: 'test',
        deleted: true,
      };
      const req = {
        body: update,
      } as RequestWithToken;
      const result = UserController.getAttributes(req);
      expect(result).to.deep.equalInAnyOrder(['ofAge', 'email', 'deleted']);
    });
  });
  describe('POST /users/{id}/fines/waive', () => {
    it("should correctly waive all user's fines", async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      const amount = user.currentFines!.fines.reduce((total, f) => total.add(f.amount), Dinero());

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({ amount: amount.toObject() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbUser = await User.findOne({ where: { id: user.id }, relations: { currentFines: true } });
      expect(dbUser.currentFines).to.be.null;
      const dbFineGroup = await UserFineGroup.findOne({ where: { id: user.currentFines!.id }, relations: { waivedTransfers: true } });
      expect(dbFineGroup.waivedTransfers).to.have.lengthOf(1);
      expect(dbFineGroup.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amount.getAmount());

      // Restore the shared user fixture so later tests see its fines again.
      await Transfer.remove(dbFineGroup.waivedTransfers);
      await User.save(user);
    });
    it("should correctly waive a part of a user's fines", async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      const amount = Dinero({ amount: 50 });

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({ amount: amount.toObject() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbUser = await User.findOne({ where: { id: user.id }, relations: { currentFines: true } });
      expect(dbUser.currentFines).to.not.be.null;
      const dbFineGroup = await UserFineGroup.findOne({ where: { id: user.currentFines!.id }, relations: { waivedTransfers: true } });
      expect(dbFineGroup.waivedTransfers).to.have.lengthOf(1);
      expect(dbFineGroup.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amount.getAmount());

      // Restore the shared user fixture so later tests see its fines again.
      await Transfer.remove(dbFineGroup.waivedTransfers);
      await User.save(user);
    });
    it('should record the waiver against the user fine group', async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      const amount = Dinero({ amount: 50 });

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({ amount: amount.toObject() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_WAIVE },
        order: { id: 'DESC' },
      });
      expect(entry.entityType).to.equal(AuditEntityType.USER_FINE_GROUP);
      expect(entry.entityId).to.equal(String(user.currentFines!.id));
      expect(entry.changes).to.deep.equal({ userId: user.id, amount: amount.toObject() });

      // Restore the shared user fixture so later tests see its fines again.
      const dbFineGroup = await UserFineGroup.findOne({ where: { id: user.currentFines!.id }, relations: { waivedTransfers: true } });
      await Transfer.remove(dbFineGroup.waivedTransfers);
      await User.save(user);
    });
    it("should correctly waive all user's fines if no body is given", async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      const amount = user.currentFines!.fines.reduce((total, f) => total.add(f.amount), Dinero());

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbUser = await User.findOne({ where: { id: user.id }, relations: { currentFines: true } });
      expect(dbUser.currentFines).to.be.null;
      const dbFineGroup = await UserFineGroup.findOne({ where: { id: user.currentFines!.id }, relations: { waivedTransfers: true } });
      expect(dbFineGroup.waivedTransfers).to.have.lengthOf(1);
      expect(dbFineGroup.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amount.getAmount());

      // Restore the shared user fixture so later tests see its fines again.
      await Transfer.remove(dbFineGroup.waivedTransfers);
      await User.save(user);
    });
    it("should correctly waive all user's fines if an empty body is given", async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      const amount = user.currentFines!.fines.reduce((total, f) => total.add(f.amount), Dinero());

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({})
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbUser = await User.findOne({ where: { id: user.id }, relations: { currentFines: true } });
      expect(dbUser.currentFines).to.be.null;
      const dbFineGroup = await UserFineGroup.findOne({ where: { id: user.currentFines!.id }, relations: { waivedTransfers: true } });
      expect(dbFineGroup.waivedTransfers).to.have.lengthOf(1);
      expect(dbFineGroup.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amount.getAmount());

      // Restore the shared user fixture so later tests see its fines again.
      await Transfer.remove(dbFineGroup.waivedTransfers);
      await User.save(user);
    });
    it('should return 400 if amount to waive is zero', async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      const amount = Dinero({ amount: 0 });

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({ amount: amount.toObject() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_WAIVE_AMOUNT',
        message: 'Amount to waive cannot be zero or negative.',
      });
    });
    it('should return 400 if amount to waive is negative', async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      const amount = Dinero({ amount: -100 });

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({ amount: amount.toObject() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_WAIVE_AMOUNT',
        message: 'Amount to waive cannot be zero or negative.',
      });
    });
    it('should return 400 if amount to waive is more than the user\'s fines', async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.not.be.null;
      let amount = user.currentFines!.fines.reduce((total, f) => total.add(f.amount), Dinero());
      amount = amount.add(Dinero({ amount: 100 }));

      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .send({ amount: amount.toObject() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_WAIVE_AMOUNT',
        message: 'Amount to waive cannot be more than the total amount of fines.',
      });
    });
    it('should return 409 if user has no fines', async () => {
      const user = ctx.users.find((u) => u.currentFines == null);
      expect((await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines).to.be.null;
      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'NO_FINES',
        message: 'User has no fines.',
      });
    });
    it('should return 404 if user does not exist', async () => {
      const res = await request(ctx.app)
        .post('/users/999999999/fines/waive')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'Unknown user ID.',
      });
    });
    it('should return 404 if user is not admin', async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      const res = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });
  describe('GET /users/{id}/transactions/sales/report', () => {
    it('should return the correct model', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        await createTransactions(debtor.id, creditor.id, 3);
        const parameters = {
          fromDate: new Date(2000, 0, 0),
          tillDate: new Date(2050, 0, 0),
        };

        const res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/sales/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(200);
        const validation = ctx.specification.validateModel(
          'ReportResponse',
          res.body,
          false,
          false,
        );
        expect(validation.valid).to.be.true;
      });
    });
    it('should create a transaction report', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const transactions = await createTransactions(debtor.id, creditor.id, 3);
        const parameters = {
          fromDate: new Date(2000, 0, 0),
          tillDate: new Date(2050, 0, 0),
        };

        const res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/sales/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(200);
        const report = res.body as ReportResponse;

        const productSum = report.data.products.reduce((sum, current) => {
          return sum += current.totalInclVat.amount;
        }, 0);
        const catSum = report.data.categories.reduce((sum, current) => {
          return sum += current.totalInclVat.amount;
        }, 0);
        const vatSum = report.data.vat.reduce((sum, current) => {
          return sum += current.totalInclVat.amount;
        }, 0);

        expect(productSum).to.equal(report.totalInclVat.amount);
        expect(catSum).to.equal(report.totalInclVat.amount);
        expect(vatSum).to.equal(report.totalInclVat.amount);
        expect(report.totalInclVat.amount).to.eq(transactions.total);
      });
    });
    it('should validate transaction filters', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const parameters = {
          fromDate: 'string' as unknown as Date,
          tillDate: new Date(2050, 0, 0),
        };

        const res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/sales/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
    });
    it('should thrown an HTTP 404 if user is undefined', async () => {
      const parameters = {
        fromDate: new Date(2000, 0, 0),
        tillDate: new Date(2050, 0, 0),
      };
      const count = await User.count();
      const id = count + 1;
      const user = await User.findOne({ where: { id } });
      expect(user).to.be.null;
      const res = await request(ctx.app)
        .get(`/users/${id}/transactions/sales/report`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query(parameters);
      expect(res.status).to.equal(404);
    });
    it('should use transaction.createdAt for sales reports when editing transaction (GH#675)', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0);
        const monthEnd = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
        const nextMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0);
        const txDate = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12, 0, 0);

        const req = await createValidTransactionRequest(debtor.id, creditor.id);
        const transactionService = new TransactionService();
        const verification = await transactionService.verifyTransaction(req);
        if (!verification.valid || !verification.context) {
          throw new Error('Invalid transaction');
        }
        const tx = await transactionService.createTransaction(req, verification.context);

        // Set transaction createdAt to previous month
        const dateStr = toMySQLString(txDate);
        await AppDataSource.query(
          `UPDATE \`transaction\` SET createdAt = '${dateStr}' WHERE id = ${tx.id}`,
        );

        // Verify transaction appears in previous month's report
        let res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/sales/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({
            fromDate: monthStart.toISOString(),
            tillDate: monthEnd.toISOString(),
          });
        expect(res.status).to.equal(200);
        const reportBefore = res.body as ReportResponse;
        const amountBefore = reportBefore.totalInclVat.amount;
        expect(amountBefore).to.be.greaterThan(0);

        // Edit the transaction (this will recreate subTransactions with new createdAt)
        const updateReq: TransactionRequest = {
          ...req,
          subTransactions: req.subTransactions.map((st) => ({
            ...st,
            subTransactionRows: st.subTransactionRows.map((row) => ({
              ...row,
              amount: row.amount + 0,
            })),
          })),
        };

        res = await request(ctx.app)
          .put(`/transactions/${tx.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(updateReq);
        expect(res.status).to.equal(200);

        // Verify transaction.createdAt is preserved
        const txAfter = await Transaction.findOne({
          where: { id: tx.id },
        });
        expect(txAfter.createdAt.getTime()).to.equal(txDate.getTime());

        // Verify transaction still appears in previous month's report (using transaction.createdAt)
        res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/sales/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({
            fromDate: monthStart.toISOString(),
            tillDate: monthEnd.toISOString(),
          });
        expect(res.status).to.equal(200);
        const reportAfter = res.body as ReportResponse;

        // Verify transaction does not appear in current month's report
        res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/sales/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({
            fromDate: monthEnd.toISOString(),
            tillDate: nextMonthEnd.toISOString(),
          });
        expect(res.status).to.equal(200);
        const reportNextMonth = res.body as ReportResponse;

        expect(reportAfter.totalInclVat.amount).to.equal(amountBefore);
        expect(reportNextMonth.totalInclVat.amount).to.equal(0);
      });
    });
  });
  describe('GET /users/{id}transactions/purchases/report', () => {
    it('should return the correct model', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        await createTransactions(debtor.id, creditor.id, 3);
        const parameters = {
          fromDate: new Date(2000, 0, 0),
          tillDate: new Date(2050, 0, 0),
        };

        const res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/purchases/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(200);
        const validation = ctx.specification.validateModel(
          'ReportResponse',
          res.body,
          false,
          false,
        );
        expect(validation.valid).to.be.true;
      });
    });
    it('should create a transaction report', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const transactions = await createTransactions(debtor.id, creditor.id, 3);
        const parameters = {
          fromDate: new Date(2000, 0, 0),
          tillDate: new Date(2050, 0, 0),
        };

        const res = await request(ctx.app)
          .get(`/users/${debtor.id}/transactions/purchases/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(200);
        const report = res.body as ReportResponse;

        const productSum = report.data.products.reduce((sum, current) => {
          return sum += current.totalInclVat.amount;
        }, 0);
        const catSum = report.data.categories.reduce((sum, current) => {
          return sum += current.totalInclVat.amount;
        }, 0);
        const vatSum = report.data.vat.reduce((sum, current) => {
          return sum += current.totalInclVat.amount;
        }, 0);

        expect(productSum).to.equal(report.totalInclVat.amount);
        expect(catSum).to.equal(report.totalInclVat.amount);
        expect(vatSum).to.equal(report.totalInclVat.amount);
        expect(report.totalInclVat.amount).to.eq(transactions.total);
      });
    });
    it('should validate transaction filters', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const parameters = {
          fromDate: 'string' as unknown as Date,
          tillDate: new Date(2050, 0, 0),
        };

        const res = await request(ctx.app)
          .get(`/users/${creditor.id}/transactions/purchases/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
    });
    it('should thrown an HTTP 404 if user is undefined', async () => {
      const parameters = {
        fromDate: new Date(2000, 0, 0),
        tillDate: new Date(2050, 0, 0),
      };
      const count = await User.count();
      const id = count + 1;
      const user = await User.findOne({ where: { id } });
      expect(user).to.be.null;
      const res = await request(ctx.app)
        .get(`/users/${id}/transactions/purchases/report`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query(parameters);
      expect(res.status).to.equal(404);
    });
  });
  describe('GET pdf', () => {
    let compileStub: sinon.SinonStub;

    beforeEach(() => {
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      sinon.restore();
    });

    describe('GET /users/{id}/transactions/sales/report/pdf', () => {
      it('should return 200 if admin', async () => {
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(200);
      });
      it('should return 502 if pdf generation fails', async () => {
        compileStub.rejects(new PdfError('Failed to generate PDF'));
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31', fileType: 'PDF' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(502);
      });
      it('should return 403 if not admin', async () => {
        const id = 2;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .query(parameters);
        expect(res.status).to.equal(403);
      });
      it('should return 400 if fromDate is not a valid date', async () => {
        const id = 1;
        const parameters = { fromDate: '41Vooooo', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 400 if tillDate is not a valid date', async () => {
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '41Vooooo' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 400 if fromDate is not before tillDate', async () => {
        const id = 1;
        const parameters = { fromDate: '2022-01-01', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 400 if fileType is not a valid fileType', async () => {
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31', fileType: '39Vooooo' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 404 if user is undefined', async () => {
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31' };
        const count = await User.count();
        const id = count + 1;
        const user = await User.findOne({ where: { id } });
        expect(user).to.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/sales/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(404);
      });
    });
    describe('GET /users/{id}/transactions/purchases/report/pdf', () => {
      it('should return 200 if admin', async () => {
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(200);
      });
      it('should return 502 if pdf generation fails', async () => {
        compileStub.rejects(new PdfError('Failed to generate PDF'));
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31', fileType: 'PDF' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(502);
      });
      it('should return 403 if not admin', async () => {
        const id = 2;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .query(parameters);
        expect(res.status).to.equal(403);
      });
      it('should return 400 if fromDate is not a valid date', async () => {
        const id = 1;
        const parameters = { fromDate: '41Vooooo', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 400 if tillDate is not a valid date', async () => {
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '41Vooooo' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 400 if fromDate is not before tillDate', async () => {
        const id = 1;
        const parameters = { fromDate: '2022-01-01', tillDate: '2021-12-31' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 400 if fileType is not a valid fileType', async () => {
        const id = 1;
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31', fileType: '39Vooooo' };
        const user = await User.findOne({ where: { id } });
        expect(user).to.not.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(400);
      });
      it('should return 404 if user is undefined', async () => {
        const parameters = { fromDate: '2021-01-01', tillDate: '2021-12-31' };
        const count = await User.count();
        const id = count + 1;
        const user = await User.findOne({ where: { id } });
        expect(user).to.be.null;
        const res = await request(ctx.app)
          .get(`/users/${id}/transactions/purchases/report/pdf`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(parameters);
        expect(res.status).to.equal(404);
      });
    });
  });

  describe('DELETE /users/{id}/roles/{roleId}', () => {
    it('should return an HTTP 204 and remove the role from user if admin', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const role = await Role.save({ name: 'Test 1', systemDefault: false } as Role);

        await AssignedRole.save({
          userId: user.id,
          roleId: role.id,
        });

        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.not.be.undefined;

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/roles/${role.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(204);

        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.be.null;
      });
    });

    it('should return an HTTP 204 if user does not have the role', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const role = await Role.save({ name: 'Unassigned delete role', systemDefault: false } as Role);
        try {
          const res = await request(ctx.app)
            .delete(`/users/${user.id}/roles/${role.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(res.status).to.equal(204);
        } finally {
          await Role.remove(role);
        }
      });
    });

    it('should return 403 if not admin', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const role = await Role.save({ name: 'Forbidden delete role', systemDefault: false } as Role);
        try {
          const res = await request(ctx.app)
            .delete(`/users/${user.id}/roles/${role.id}`)
            .set('Authorization', `Bearer ${ctx.userToken}`);
          expect(res.status).to.equal(403);
        } finally {
          await Role.remove(role);
        }
      });

    });

    it('should return 404 if user does not exist', async () => {
      const role = await Role.save({ name: 'Unknown user delete role', systemDefault: false } as Role);
      try {
        const res = await request(ctx.app)
          .delete(`/users/999999999/roles/${role.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        });
      } finally {
        await Role.remove(role);
      }
    });

    it('should return 404 if role does not exist', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const res = await request(ctx.app)
          .delete(`/users/${user.id}/roles/999999999`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'ROLE_NOT_FOUND',
          message: 'Role not found.',
        });
      });
    });

    it('should return an HTTP 400 SYSTEM_DEFAULT_ROLE and keep the assignment when deleting a system default role', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const systemRole = await Role.findOne({ where: { systemDefault: true } });
        await AssignedRole.save({ userId: user.id, roleId: systemRole.id });
        try {
          const res = await request(ctx.app)
            .delete(`/users/${user.id}/roles/${systemRole.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(res.status).to.equal(400);
          expect(res.body.code).to.equal('SYSTEM_DEFAULT_ROLE');
          expect(await AssignedRole.findOne({
            where: { userId: user.id, roleId: systemRole.id },
          })).to.not.be.null;
        } finally {
          await AssignedRole.delete({ userId: user.id, roleId: systemRole.id });
        }
      });
    });
  });
  describe('POST /users/{id}/roles', () => {
    it('should return an HTTP 204 and add the role to user if admin', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const role = await Role.save({ name: 'Test 2', systemDefault: false } as Role);

        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.be.null;

        const res = await request(ctx.app)
          .post(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ roleId: role.id });
        expect(res.status).to.equal(204);

        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.not.be.null;
      });
    });
    it('should return an HTTP 404 if role does not exist', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const res = await request(ctx.app)
          .post(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ roleId: 999999999 });
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'ROLE_NOT_FOUND',
          message: 'Role not found.',
        });
      });
    });

    it('should return 403 if not admin', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const res = await request(ctx.app)
          .post(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .send({ roleId: 1 });
        expect(res.status).to.equal(403);
      });
    });

    it('should return an HTTP 400 and assign nothing if the body has no roleId', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const res = await request(ctx.app)
          .post(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({});
        expect(res.status).to.equal(400);
        expect(res.body.valid).to.be.false;
        expect(await AssignedRole.count({ where: { userId: user.id } })).to.equal(0);
      });
    });

    it('should return an HTTP 404 if the user is deleted', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const role = await Role.save({ name: 'Role for deleted user', systemDefault: false } as Role);
        await User.update(user.id, { deleted: true });
        const res = await request(ctx.app)
          .post(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ roleId: role.id });
        expect(res.status).to.equal(404);
        expect(res.body.code).to.equal('USER_NOT_FOUND');
        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.be.null;
        await Role.remove(role);
      });
    });

    it('should return an HTTP 403 ROLE_ESCALATION when the role grants more than the requester has', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (assigner: User, target: User) => {
        const assignerRole = await Role.save({ name: 'Role assigners', systemDefault: false } as Role);
        await Permission.save([{ roleId: assignerRole.id, entity: 'Roles', action: 'create', relation: 'all', attributes: ['*'] }]);
        const powerful = await Role.save({ name: 'Powerful role', systemDefault: false } as Role);
        await Permission.save([{ roleId: powerful.id, entity: 'Transfer', action: 'create', relation: 'all', attributes: ['*'] }]);

        const token = await ctx.tokenHandler.signToken({
          user: assigner, roles: [assignerRole.name], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
        }, 'nonce');

        // Assigning the role to someone else, or to oneself, is refused alike.
        for (const userId of [target.id, assigner.id]) {
          const res = await request(ctx.app)
            .post(`/users/${userId}/roles`)
            .set('Authorization', `Bearer ${token}`)
            .send({ roleId: powerful.id });
          expect(res.status).to.equal(403);
          expect(res.body.code).to.equal('ROLE_ESCALATION');
          expect(await AssignedRole.findOne({ where: { userId, roleId: powerful.id } })).to.be.null;
        }

        // A role within the requester's own permissions can be assigned.
        const res = await request(ctx.app)
          .post(`/users/${target.id}/roles`)
          .set('Authorization', `Bearer ${token}`)
          .send({ roleId: assignerRole.id });
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.ROLE_ASSIGN, entityId: String(assignerRole.id) },
        });
        expect(entry).to.not.be.null;
        expect(entry.entityType).to.equal(AuditEntityType.ROLE);
        expect(entry.actor.id).to.equal(assigner.id);
        expect(entry.changes).to.deep.equal({ userId: target.id });

        await Role.remove([assignerRole, powerful]);
      });
    });

    it('should return an HTTP 400 SYSTEM_DEFAULT_ROLE when assigning a system default role', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const systemRole = await Role.findOne({ where: { systemDefault: true } });
        const res = await request(ctx.app)
          .post(`/users/${user.id}/roles`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ roleId: systemRole.id });
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('SYSTEM_DEFAULT_ROLE');
        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: systemRole.id } })).to.be.null;
      });
    });

    it('should return an HTTP 409 ROLE_MANAGEMENT_LOCKOUT when unassigning the last manager via DELETE', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const role = await Role.save({ name: 'Last HTTP managers', systemDefault: false } as Role);
        await Permission.save([{ roleId: role.id, entity: 'Role', action: 'update', relation: 'all', attributes: ['*'] }]);
        await AssignedRole.save({ roleId: role.id, userId: user.id });

        const res = await request(ctx.app)
          .delete(`/users/${user.id}/roles/${role.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('ROLE_MANAGEMENT_LOCKOUT');
        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.not.be.null;
        await Role.remove(role);
      });
    });
  });

  const saveWrapped = (userId: number, year: number) => Wrapped.save(Object.assign(new Wrapped(), {
    userId,
    year,
    transactionCount: 10,
    transactionPercentile: 75.5,
    transactionMaxDate: new Date(year, 6, 15),
    transactionMaxAmount: 5,
    transactionHeatmap: [1, 2, 3],
    previousTransactionCount: 8,
    totalSpent: Dinero({ amount: 1000 }),
    previousTotalSpent: Dinero({ amount: 800 }),
    borrelSpent: Dinero({ amount: 600 }),
    spentPercentile: 80,
    topProducts: [{ id: 1, name: 'Beer', count: 10, totalInclVat: 1000, rank: 1 }],
    categories: [{ id: 1, name: 'Alcoholic', totalInclVat: 1000 }],
    hourHistogram: new Array(24).fill(0),
    daytimeTransactionCount: 0,
    itemCount: 12,
    alcoholicItemCount: 10,
    distinctProducts: 2,
    biggestRoundItems: 4,
    biggestRoundSpent: Dinero({ amount: 400 }),
    biggestRoundDate: new Date(year, 6, 15, 22),
    topUpCount: 1,
    topUpTotal: Dinero({ amount: 2000 }),
    fineCount: 0,
    fineTotal: Dinero({ amount: 0 }),
    syncedFrom: new Date(year, 0, 1),
    syncedTo: new Date(),
  }));

  const deleteWrapped = async () => {
    await WrappedOrganMember.createQueryBuilder().delete().execute();
    await Wrapped.createQueryBuilder().delete().execute();
  };

  describe('PATCH /users/:id when withdrawing consent', () => {
    it('rolls back consent and Wrapped on cleanup failure, then withdraws both on retry', async () => {
      const { id } = ctx.users[0];
      await User.update(id, { extensiveDataProcessing: true });
      await saveWrapped(id, 2021);
      const withdraw = () => request(ctx.app)
        .patch(`/users/${id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ extensiveDataProcessing: false });

      const cleanup = WrappedService.prototype.deleteWrappedForUser;
      const failingCleanup = sinon.stub(WrappedService.prototype, 'deleteWrappedForUser')
        .callsFake(async function (this: WrappedService, userId: number) {
          await cleanup.call(this, userId);
          throw new Error('Simulated cleanup failure');
        });
      try {
        expect((await withdraw()).status).to.equal(500);
        expect((await User.findOneByOrFail({ id })).extensiveDataProcessing).to.be.true;
        expect(await Wrapped.countBy({ userId: id, year: 2021 })).to.equal(1);
      } finally {
        failingCleanup.restore();
      }

      expect((await withdraw()).status).to.equal(200);
      expect((await User.findOneByOrFail({ id })).extensiveDataProcessing).to.be.false;
      expect(await Wrapped.countBy({ userId: id, year: 2021 })).to.equal(0);
    });
  });

  describe('GET /users/:id/wrapped', () => {
    beforeEach(deleteWrapped);

    it('should return the most recent wrapped of the user', async () => {
      const user = ctx.users[0];
      await saveWrapped(user.id, 2023);
      await saveWrapped(user.id, 2022);
      await WrappedOrganMember.save(Object.assign(new WrappedOrganMember(), {
        userId: user.id,
        year: 2023,
        organId: ctx.organ.id,
        ordinalTransactionCreated: 0,
        ordinalTurnoverCreated: 1,
        transactionsCreated: 3,
        turnoverCreated: Dinero({ amount: 300 }),
        customersServed: 2,
        sellerCount: 4,
      }));

      const res = await request(ctx.app)
        .get(`/users/${user.id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('WrappedResponse', res.body, false, true).valid).to.be.true;
      expect(res.body.year).to.equal(2023);
      expect(res.body.transactions.transactionHeatmap).to.deep.equal([1, 2, 3]);
      expect(res.body.organs).to.have.length(1);
      expect(res.body.organs[0].organ.id).to.equal(ctx.organ.id);
      expect(res.body.organs[0].ordinalTurnoverCreated).to.equal(1);
    });

    it('should return the wrapped of the requested year', async () => {
      const user = ctx.users[0];
      await saveWrapped(user.id, 2023);
      await saveWrapped(user.id, 2022);

      const res = await request(ctx.app)
        .get(`/users/${user.id}/wrapped`)
        .query({ year: 2022 })
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.year).to.equal(2022);
    });

    it('should return 404 when the user has no wrapped for the requested year', async () => {
      const user = ctx.users[0];
      await saveWrapped(user.id, 2023);

      const res = await request(ctx.app)
        .get(`/users/${user.id}/wrapped`)
        .query({ year: 2021 })
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'WRAPPED_NOT_FOUND',
        message: 'Wrapped not found for user.',
      });
    });

    it('should return 400 when the year is not a number', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/wrapped`)
        .query({ year: 'last' })
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(400);
    });

    it('should return 403 for the wrapped of another user', async () => {
      const otherUser = ctx.users[1];
      await saveWrapped(otherUser.id, 2023);

      const res = await request(ctx.app)
        .get(`/users/${otherUser.id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('POST /users/:id/wrapped', () => {
    const setEligible = (extensiveDataProcessing: boolean) => User.update(ctx.users[0].id, { extensiveDataProcessing });

    beforeEach(async () => {
      await deleteWrapped();
      await setEligible(true);
      process.env.WRAPPED_YEAR = '2023';
    });

    afterAll(async () => {
      delete process.env.WRAPPED_YEAR;
      await setEligible(ctx.users[0].extensiveDataProcessing);
    });

    it('should compute and return the wrapped of the user', async () => {
      const res = await request(ctx.app)
        .post(`/users/${ctx.users[0].id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('WrappedResponse', res.body, false, true).valid).to.be.true;
      expect(res.body.userId).to.equal(ctx.users[0].id);
      expect(res.body.year).to.equal(2023);
    });

    it('should record computing the wrapped and skip reuse of an existing one', async () => {
      const filter = {
        action: AuditAction.USER_COMPUTE_WRAPPED,
        entityType: AuditEntityType.USER,
        entityId: String(ctx.users[0].id),
      };
      const before = await AuditLogEntry.count({ where: filter });

      const res = await request(ctx.app)
        .post(`/users/${ctx.users[0].id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);

      const entries = await AuditLogEntry.find({ where: filter, order: { id: 'DESC' } });
      expect(entries).to.have.length(before + 1);
      expect(entries[0].actor.id).to.equal(ctx.users[0].id);
      expect(entries[0].changes).to.deep.equal({ year: 2023 });

      const second = await request(ctx.app)
        .post(`/users/${ctx.users[0].id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(second.status).to.equal(200);
      expect(await AuditLogEntry.count({ where: filter })).to.equal(before + 1);
    });

    it('should return an existing wrapped without computing it again', async () => {
      await saveWrapped(ctx.users[0].id, 2023);

      const res = await request(ctx.app)
        .post(`/users/${ctx.users[0].id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.transactions.transactionHeatmap).to.deep.equal([1, 2, 3]);
    });

    it('should return 404 when the user does not allow extensive data processing', async () => {
      await setEligible(false);

      const res = await request(ctx.app)
        .post(`/users/${ctx.users[0].id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(404);
    });

    it('should return 403 for the wrapped of another user', async () => {
      const res = await request(ctx.app)
        .post(`/users/${ctx.users[1].id}/wrapped`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('GET /users/{id}/export', () => {
    afterEach(deleteWrapped);

    const getExport = (userId: number, token: string) => request(ctx.app)
      .get(`/users/${userId}/export`)
      .set('Authorization', `Bearer ${token}`);

    it('should export all personal data of the own user', async () => {
      const user = ctx.users[0];
      await saveWrapped(user.id, 2023);
      const dashboardTheme = { organId: ctx.organ.id, organName: ctx.organ.firstName };
      await new UserSettingsStore().setSetting(user.id, 'dashboardTheme', dashboardTheme);
      const notification = await NotificationLog.save(Object.assign(new NotificationLog(), {
        user, handler: NotificationChannels.EMAIL, type: NotificationTypes.UserDebtNotification,
      }));

      const res = await getExport(user.id, ctx.userToken);
      await UserSetting.delete({ userId: user.id });
      await NotificationLog.delete({ id: notification.id });

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('UserDataExportResponse', res.body, false, true).valid).to.be.true;
      const body = res.body as UserDataExportResponse;
      expect(body.user.id).to.equal(user.id);
      expect(body.roles).to.include('User');
      expect(body.settings.dashboardTheme).to.deep.equal(dashboardTheme);
      expect(body.wrapped.map((w) => w.year)).to.deep.equal([2023]);
      expect(body.notifications).to.deep.equal([{
        type: NotificationTypes.UserDebtNotification,
        handler: NotificationChannels.EMAIL,
        createdAt: notification.createdAt.toISOString(),
      }]);

      const balance = await new BalanceService().getBalance(user.id);
      expect(body.balance.id).to.equal(user.id);
      expect(body.balance.amount).to.deep.equal(balance.amount);

      const deposits = await StripeDeposit.find({ where: { to: { id: user.id } } });
      expect(body.deposits.map((d) => d.id)).to.deep.equalInAnyOrder(deposits.map((d) => d.id));

      const purchases = await Transaction.find({ where: { from: { id: user.id } } });
      expect(purchases).to.not.be.empty;
      expect(body.transactions.map((t) => t.id)).to.deep.equalInAnyOrder(purchases.map((t) => t.id));

      const transfers = await Transfer.find({ where: [{ fromId: user.id }, { toId: user.id }] });
      expect(transfers).to.not.be.empty;
      expect(body.transfers.map((t) => t.id)).to.deep.equalInAnyOrder(transfers.map((t) => t.id));
    });

    it('should export the same transactions as the transaction endpoint, with other persons redacted', async () => {
      const user = ctx.users[0];
      const res = await getExport(user.id, ctx.userToken);
      expect(res.status).to.equal(200);

      const service = new TransactionService();
      const exported = (res.body as UserDataExportResponse).transactions;
      expect(exported).to.not.be.empty;

      const userTypes = new Map(
        (await User.find({ select: { id: true, type: true } })).map((u) => [u.id, u.type]),
      );
      const expectedRef = (ref: UserResponse | { id: number }) => {
        const type = userTypes.get(ref.id);
        const keep = ref.id === user.id
          || type === UserType.ORGAN
          || type === UserType.POINT_OF_SALE
          || type === UserType.INTEGRATION;
        return keep ? ref : REDACTED_USER;
      };

      await Promise.all(exported.map(async (transaction) => {
        const raw = JSON.parse(JSON.stringify(
          TransactionService.asTransactionResponse(
            await service.getSingleTransaction(transaction.id),
            await service.isPaidByTerminal(transaction.id),
          ),
        ));
        raw.from = expectedRef(raw.from);
        raw.createdBy = expectedRef(raw.createdBy);
        raw.subTransactions = raw.subTransactions.map((sub: typeof transaction.subTransactions[number]) => ({
          ...sub,
          to: expectedRef(sub.to),
        }));
        expect(transaction).to.deep.equal(raw);
      }));
    });

    it('should export the current balance for a waiting payout request and the stored amount for a denied one', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const service = new PayoutRequestService();
        const create = () => service.createPayoutRequest({
          forId: user.id, bankAccountNumber: 'NL91ABNA0417164300', bankAccountName: 'Subject Member',
        }, user);
        await generateBalance(500, user.id);
        const denied = await create();
        await service.updateStatus(denied.id, PayoutRequestState.DENIED, ctx.users[0]);
        const waiting = await create();
        await generateBalance(250, user.id);

        const res = await getExport(user.id, userToken);

        expect(res.status).to.equal(200);
        const amounts = (res.body as UserDataExportResponse).payoutRequests.map((r) => [r.id, r.amount.amount]);
        expect(amounts).to.deep.equalInAnyOrder([[denied.id, 500], [waiting.id, 750]]);
      });
    });

    it('should not export authentication secrets', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'exportSecretNfcCode' });

        const res = await getExport(user.id, userToken);

        expect(res.status).to.equal(200);
        expect((res.body as UserDataExportResponse).authenticators.nfc).to.be.true;
        expect(JSON.stringify(res.body)).to.not.include('exportSecretNfcCode');
      });
    });

    it('should return 403 when exporting another user', async () => {
      const res = await getExport(ctx.users[1].id, ctx.userToken);
      expect(res.status).to.equal(403);
    });

    it('should return 403 for a seller who may read but not export other users', async () => {
      const sellerToken = await signTokenFor(ctx.users[1], ctx.tokenHandler, 'nonce', [ctx.organ]);
      const read = await request(ctx.app)
        .get(`/users/${ctx.users[2].id}`)
        .set('Authorization', `Bearer ${sellerToken}`);
      expect(read.status).to.equal(200);

      const res = await getExport(ctx.users[2].id, sellerToken);
      expect(res.status).to.equal(403);
    });

    it('should export another user if admin', async () => {
      const res = await getExport(ctx.users[1].id, ctx.adminToken);
      expect(res.status).to.equal(200);
      expect((res.body as UserDataExportResponse).user.id).to.equal(ctx.users[1].id);
    });

    it('should export a deleted user if admin', async () => {
      const res = await getExport(ctx.deletedUser.id, ctx.adminToken);
      expect(res.status).to.equal(200);
      expect((res.body as UserDataExportResponse).user.deleted).to.be.true;
    });

    it('should return 400 for an organ', async () => {
      const res = await getExport(ctx.organ.id, ctx.adminToken);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_USER_TYPE');
    });

    it('should return 400 for invoice users, which the treasurer manages', async () => {
      const invoiceUser = await User.findOne({ where: { type: UserType.INVOICE, deleted: false } });
      expect(invoiceUser).to.not.be.null;

      const res = await getExport(invoiceUser.id, ctx.adminToken);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_USER_TYPE');
    });

    it('should export a local admin, also when they ask for their own data', async () => {
      const localAdmin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN, deleted: false, id: Not(ctx.users[6].id) } });
      expect(localAdmin).to.not.be.null;
      expect(ctx.users[6].type).to.equal(UserType.LOCAL_ADMIN);

      const [otherRes, ownRes] = await Promise.all([
        getExport(localAdmin.id, ctx.adminToken),
        // ctx.adminToken belongs to ctx.users[6], a local admin.
        getExport(ctx.users[6].id, ctx.adminToken),
      ]);
      expect(otherRes.status).to.equal(200);
      expect(ownRes.status).to.equal(200);
      expect((otherRes.body as UserDataExportResponse).user.id).to.equal(localAdmin.id);
      expect((ownRes.body as UserDataExportResponse).user.id).to.equal(ctx.users[6].id);
    });

    it('should return 404 for a point of sale user', async () => {
      const posUser = await User.findOne({ where: { type: UserType.POINT_OF_SALE } });
      const res = await getExport(posUser.id, ctx.adminToken);
      expect(res.status).to.equal(404);
    });

    it('should return 404 for a nonexistent user', async () => {
      const res = await getExport(999999999, ctx.adminToken);
      expect(res.status).to.equal(404);
    });

    it('should redact other natural persons while keeping organs and records intact', async () => {
      const subject = await User.save(Object.assign(new User(), {
        firstName: 'Subject',
        lastName: 'Member',
        type: UserType.MEMBER,
        email: 'export-subject@example.com',
        active: true,
        tosRequired: false,
      } as User));
      const canary = await User.save(Object.assign(new User(), {
        firstName: 'CanaryFirst',
        lastName: 'WitnessLast',
        nickname: 'CanaryNick',
        type: UserType.MEMBER,
        email: 'canary-witness@example.com',
        active: true,
        tosRequired: false,
      } as User));
      await MemberUser.save(Object.assign(new MemberUser(), {
        userId: canary.id,
        user: canary,
        memberId: 987654,
      }));
      const subjectToken = await signTokenFor(subject, ctx.tokenHandler);

      // Organ membership + Wrapped organ entry (should NOT be redacted).
      await OrganMembership.save(Object.assign(new OrganMembership(), {
        userId: subject.id,
        user: subject,
        organId: ctx.organ.id,
        organ: ctx.organ,
        index: 0,
      }));
      await saveWrapped(subject.id, 2023);
      await WrappedOrganMember.save(Object.assign(new WrappedOrganMember(), {
        userId: subject.id,
        user: subject,
        organId: ctx.organ.id,
        organ: ctx.organ,
        year: 2023,
        ordinalTransactionCreated: 0,
        ordinalTurnoverCreated: 0,
        transactionsCreated: 1,
        turnoverCreated: Dinero({ amount: 100 }),
        customersServed: 1,
        sellerCount: 1,
      }));

      // Transaction: canary charges subject; one sub-transaction to canary, one to organ.
      const tx = await Transaction.save(Object.assign(new Transaction(), {
        from: subject,
        createdBy: canary,
        pointOfSale: ctx.pointOfSaleRevisions[0],
      }));
      const subCanary = await SubTransaction.save(Object.assign(new SubTransaction(), {
        transaction: tx,
        to: canary,
        container: ctx.containerRevisions[0],
      }));
      await SubTransactionRow.save(Object.assign(new SubTransactionRow(), {
        subTransaction: subCanary,
        product: ctx.productRevisions[0],
        amount: 1,
      }));
      const subOrgan = await SubTransaction.save(Object.assign(new SubTransaction(), {
        transaction: tx,
        to: ctx.organ,
        container: ctx.containerRevisions[0],
      }));
      await SubTransactionRow.save(Object.assign(new SubTransactionRow(), {
        subTransaction: subOrgan,
        product: ctx.productRevisions[0],
        amount: 1,
      }));

      // Payout request approved by canary.
      const payoutRequest = await PayoutRequest.save(Object.assign(new PayoutRequest(), {
        requestedBy: subject,
        approvedBy: canary,
        amount: Dinero({ amount: 500 }),
        bankAccountNumber: 'NL91ABNA0417164300',
        bankAccountName: 'Subject Member',
      }));
      await PayoutRequestStatus.save(Object.assign(new PayoutRequestStatus(), {
        payoutRequest,
        state: PayoutRequestState.APPROVED,
        changedBy: canary,
      }));

      // Invoice addressed to subject with status changed by canary.
      const invoiceTransfer = await Transfer.save(Object.assign(new Transfer(), {
        to: subject,
        toId: subject.id,
        amountInclVat: Dinero({ amount: 250 }),
        description: 'Invoice transfer',
      }));
      const invoice = await Invoice.save(Object.assign(new Invoice(), {
        to: subject,
        toId: subject.id,
        transfer: invoiceTransfer,
        addressee: 'Subject Member',
        attention: 'Attn: CanaryFirst',
        reference: 'INV-CANARY-1',
        street: 'Main St 1',
        postalCode: '5612AB',
        city: 'Eindhoven',
        country: 'NL',
        description: 'Invoice mentioning CanaryNick',
      }));
      await InvoiceStatus.save(Object.assign(new InvoiceStatus(), {
        invoice,
        changedBy: canary,
        state: InvoiceState.SENT,
      }));

      // Seller payout for subject with canary name in reference and transfer description.
      const sellerPayoutTransfer = await Transfer.save(Object.assign(new Transfer(), {
        from: subject,
        fromId: subject.id,
        amountInclVat: Dinero({ amount: 350 }),
        description: 'Seller payout: Q1 payout for CanaryFirst',
      }));
      const sellerPayout = await SellerPayout.save(Object.assign(new SellerPayout(), {
        requestedBy: subject,
        transfer: sellerPayoutTransfer,
        amount: Dinero({ amount: 350 }),
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-04-01T00:00:00.000Z'),
        reference: 'Q1 payout for CanaryFirst',
      }));

      // Manual transfers in both directions.
      const fromCanary = await Transfer.save(Object.assign(new Transfer(), {
        from: canary,
        fromId: canary.id,
        to: subject,
        toId: subject.id,
        amountInclVat: Dinero({ amount: 100 }),
        description: 'CanaryFirst paid you back for pizza',
      }));
      const toCanary = await Transfer.save(Object.assign(new Transfer(), {
        from: subject,
        fromId: subject.id,
        to: canary,
        toId: canary.id,
        amountInclVat: Dinero({ amount: 100 }),
        description: 'Paid back CanaryFirst WitnessLast',
      }));

      // Payment request created and externally fulfilled by canary.
      const paymentRequest = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: subject,
        createdBy: canary,
        amount: Dinero({ amount: 300 }),
        expiresAt: new Date(Date.now() + 86400_000),
        description: 'Top up collected by CanaryFirst',
      }));
      await AppDataSource.manager.transaction(
        (manager) => new PaymentRequestService(manager).markFulfilledExternally(
          paymentRequest,
          'cash handed to CanaryFirst',
          canary,
        ),
      );
      // Unpaid (cancelled and pending) payment requests for subject created by canary.
      const cancelledPr = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: subject,
        createdBy: canary,
        cancelledAt: new Date(),
        cancelledBy: canary,
        amount: Dinero({ amount: 200 }),
        expiresAt: new Date(Date.now() + 86400_000),
        description: 'Cancelled, CanaryFirst entered the wrong amount',
      }));
      const pendingPr = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: subject,
        createdBy: canary,
        amount: Dinero({ amount: 250 }),
        expiresAt: new Date(Date.now() + 86400_000),
        description: 'Pending, ask CanaryNick',
      }));

      // Subject-created transaction charging canary, plus a sub-transaction crediting subject (sale).
      const createdTx = await Transaction.save(Object.assign(new Transaction(), {
        from: canary,
        createdBy: subject,
        pointOfSale: ctx.pointOfSaleRevisions[0],
      }));
      const saleSub = await SubTransaction.save(Object.assign(new SubTransaction(), {
        transaction: createdTx,
        to: subject,
        container: ctx.containerRevisions[0],
      }));
      await SubTransactionRow.save(Object.assign(new SubTransactionRow(), {
        subTransaction: saleSub,
        product: ctx.productRevisions[0],
        amount: 2,
      }));
      // Self-sale sub-transaction on subject's own purchase should be excluded from `sales`.
      const selfSaleSub = await SubTransaction.save(Object.assign(new SubTransaction(), {
        transaction: tx,
        to: subject,
        container: ctx.containerRevisions[0],
      }));
      await SubTransactionRow.save(Object.assign(new SubTransactionRow(), {
        subTransaction: selfSaleSub,
        product: ctx.productRevisions[0],
        amount: 1,
      }));

      // Audit log entries: one by subject with canary PII in `changes`, one by canary (must not appear).
      const subjectAudit = await AuditLogEntry.save(Object.assign(new AuditLogEntry(), {
        actor: subject,
        actorName: 'Subject Member',
        action: AuditAction.PAYMENT_REQUEST_CREATE,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: 'audit-entity-1',
        changes: { summary: 'CanaryFirst WitnessLast canary-witness@example.com' },
      }));
      const canaryAudit = await AuditLogEntry.save(Object.assign(new AuditLogEntry(), {
        actor: canary,
        actorName: 'CanaryFirst WitnessLast',
        action: AuditAction.INVOICE_UPDATE,
        entityType: AuditEntityType.INVOICE,
        entityId: String(invoice.id),
        changes: { state: 'SENT' },
      }));

      // Payment requests created by subject: one for canary (redacted), one for organ (kept), one for self (excluded).
      const prForCanary = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: canary,
        createdBy: subject,
        cancelledAt: new Date(),
        cancelledBy: subject,
        amount: Dinero({ amount: 400 }),
        expiresAt: new Date(Date.now() + 86400_000),
        description: 'Created for another member',
      }));
      const prForOrgan = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: ctx.organ,
        createdBy: subject,
        amount: Dinero({ amount: 450 }),
        expiresAt: new Date(Date.now() + 86400_000),
        description: 'Created for an organ',
      }));
      const prForSelf = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: subject,
        createdBy: subject,
        amount: Dinero({ amount: 150 }),
        expiresAt: new Date(Date.now() + 86400_000),
        description: 'Created for self',
      }));

      const res = await getExport(subject.id, subjectToken);
      expect(res.status).to.equal(200);

      const body = res.body as UserDataExportResponse;
      const serialized = JSON.stringify(body);
      expect(serialized).to.not.include('CanaryFirst');
      expect(serialized).to.not.include('WitnessLast');
      expect(serialized).to.not.include('CanaryNick');
      expect(serialized).to.not.include('canary-witness@example.com');
      expect(serialized).to.not.include('987654');
      expect(serialized).to.not.include(`by ${canary.id}`);

      // Recursively ensure no user-shaped object still carries canary.id.
      const seenUserIds: number[] = [];
      const collectUserIds = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
          value.forEach(collectUserIds);
          return;
        }
        const rec = value as Record<string, unknown>;
        if (typeof rec.id === 'number' && 'firstName' in rec && 'lastName' in rec) {
          seenUserIds.push(rec.id);
        }
        Object.values(rec).forEach(collectUserIds);
      };
      collectUserIds(body);
      expect(seenUserIds).to.not.include(canary.id);

      // Verify each record is still present and explicitly redacted (no false passes).
      expect(body.transactions).to.have.lengthOf(1);
      expect(body.transactions[0].createdBy).to.deep.equal(REDACTED_USER);
      const exportedSubs = body.transactions[0].subTransactions;
      expect(exportedSubs.find((s) => s.id === subCanary.id)?.to).to.deep.equal(REDACTED_USER);
      expect(exportedSubs.find((s) => s.id === subOrgan.id)?.to.id).to.equal(ctx.organ.id);

      expect(body.payoutRequests).to.have.lengthOf(1);
      expect(body.payoutRequests[0].approvedBy).to.deep.equal(REDACTED_USER);
      expect(body.payoutRequests[0].statuses[0].changedBy).to.deep.equal(REDACTED_USER);

      const exportedInvoiceTransfer = body.transfers.find((t) => t.id === invoiceTransfer.id);
      expect(exportedInvoiceTransfer?.invoice?.currentState.changedBy).to.deep.equal(REDACTED_USER);
      expect(exportedInvoiceTransfer?.invoice?.attention).to.equal(REDACTED_TEXT);
      expect(exportedInvoiceTransfer?.invoice?.description).to.equal(REDACTED_TEXT);
      expect(exportedInvoiceTransfer?.invoice?.addressee).to.equal('Subject Member');
      expect(exportedInvoiceTransfer?.invoice?.reference).to.equal('INV-CANARY-1');

      // The linked invoice transfer keeps its system-generated description.
      expect(exportedInvoiceTransfer?.description).to.equal('Invoice transfer');

      // Seller payout: reference and its copy in transfer.description are redacted.
      const exportedSellerPayoutTransfer = body.transfers.find((t) => t.id === sellerPayoutTransfer.id);
      expect(exportedSellerPayoutTransfer?.sellerPayout?.id).to.equal(sellerPayout.id);
      expect(exportedSellerPayoutTransfer?.sellerPayout?.reference).to.equal(REDACTED_TEXT);
      expect(exportedSellerPayoutTransfer?.description).to.equal(`Seller payout: ${REDACTED_TEXT}`);

      // Manual transfers: counterparty and admin-typed description are both redacted.
      const exportedFromCanary = body.transfers.find((t) => t.id === fromCanary.id);
      const exportedToCanary = body.transfers.find((t) => t.id === toCanary.id);
      expect(exportedFromCanary?.from).to.deep.equal(REDACTED_USER);
      expect(exportedFromCanary?.description).to.equal(REDACTED_TEXT);
      expect(exportedToCanary?.to).to.deep.equal(REDACTED_USER);
      expect(exportedToCanary?.description).to.equal(REDACTED_TEXT);

      const exportedPrTransfer = body.transfers.find((t) => t.paymentRequest?.uuid === paymentRequest.id);
      expect(exportedPrTransfer?.paymentRequest?.createdBy).to.deep.equal(REDACTED_USER);
      expect(exportedPrTransfer?.paymentRequest?.fulfilledBy).to.deep.equal(REDACTED_USER);
      expect(exportedPrTransfer?.paymentRequest?.description).to.equal(REDACTED_TEXT);
      expect(exportedPrTransfer?.description).to.equal(
        `PaymentRequest ${paymentRequest.id} fulfilled externally by Redacted: ${REDACTED_TEXT}`,
      );

      // Organs must NOT be redacted.
      expect(body.organs.map((o) => o.id)).to.include(ctx.organ.id);
      expect(body.wrapped[0].organs[0].organ.id).to.equal(ctx.organ.id);

      // createdTransactions and sales have a minimal shape, without buyer or product rows.
      const expectedTotal = ctx.productRevisions[0].priceInclVat.multiply(2).toObject();
      expect(body.createdTransactions).to.have.lengthOf(1);
      expect(Object.keys(body.createdTransactions[0])).to.have.members([
        'id', 'createdAt', 'pointOfSale', 'totalPriceInclVat',
      ]);
      expect(body.createdTransactions[0].id).to.equal(createdTx.id);
      expect(body.createdTransactions[0].pointOfSale.id).to.equal(ctx.pointOfSaleRevisions[0].pointOfSale.id);
      expect(body.createdTransactions[0].totalPriceInclVat).to.deep.equal(expectedTotal);

      expect(body.sales).to.have.lengthOf(1);
      expect(Object.keys(body.sales[0])).to.have.members([
        'id', 'createdAt', 'pointOfSale', 'totalPriceInclVat',
      ]);
      expect(body.sales[0].id).to.equal(saleSub.id);
      expect(body.sales[0].pointOfSale.id).to.equal(ctx.pointOfSaleRevisions[0].pointOfSale.id);
      expect(body.sales[0].totalPriceInclVat).to.deep.equal(expectedTotal);

      // auditLog contains only the subject's entries, without `changes` or `actor`.
      expect(body.auditLog).to.have.lengthOf(1);
      expect(Object.keys(body.auditLog[0])).to.have.members([
        'action', 'entityType', 'entityId', 'createdAt',
      ]);
      expect(body.auditLog[0].action).to.equal(AuditAction.PAYMENT_REQUEST_CREATE);
      expect(body.auditLog[0].entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(body.auditLog[0].entityId).to.equal('audit-entity-1');

      // paymentRequests includes paid, cancelled, pending, and self-created requests for the subject.
      expect(body.paymentRequests.map((pr) => pr.uuid)).to.deep.equalInAnyOrder([
        paymentRequest.id,
        cancelledPr.id,
        pendingPr.id,
        prForSelf.id,
      ]);
      const exportedCancelledPr = body.paymentRequests.find((pr) => pr.uuid === cancelledPr.id);
      expect(exportedCancelledPr?.status).to.equal('CANCELLED');
      expect(exportedCancelledPr?.createdBy).to.deep.equal(REDACTED_USER);
      expect(exportedCancelledPr?.cancelledBy).to.deep.equal(REDACTED_USER);
      const exportedPendingPr = body.paymentRequests.find((pr) => pr.uuid === pendingPr.id);
      expect(exportedPendingPr?.status).to.equal('PENDING');
      expect(exportedPendingPr?.createdBy).to.deep.equal(REDACTED_USER);
      expect(exportedPendingPr?.cancelledBy).to.be.null;
      expect(exportedPendingPr?.fulfilledBy).to.be.null;
      const exportedPaidPr = body.paymentRequests.find((pr) => pr.uuid === paymentRequest.id);
      expect(exportedPaidPr?.status).to.equal('PAID');
      expect(exportedPaidPr?.createdBy).to.deep.equal(REDACTED_USER);
      expect(exportedPaidPr?.fulfilledBy).to.deep.equal(REDACTED_USER);
      const exportedSelfPr = body.paymentRequests.find((pr) => pr.uuid === prForSelf.id);
      expect(exportedSelfPr?.createdBy.id).to.equal(subject.id);
      // Descriptions someone else typed are redacted; the subject's own are kept.
      [exportedCancelledPr, exportedPendingPr, exportedPaidPr].forEach((pr) => {
        expect(pr?.description).to.equal(REDACTED_TEXT);
      });
      expect(exportedSelfPr?.description).to.equal('Created for self');

      // createdPaymentRequests: `for` is redacted for a person, kept for an organ, and self is excluded.
      expect(body.createdPaymentRequests.map((pr) => pr.uuid)).to.deep.equalInAnyOrder([
        prForCanary.id,
        prForOrgan.id,
      ]);
      const exportedPrCanary = body.createdPaymentRequests.find((pr) => pr.uuid === prForCanary.id);
      expect(exportedPrCanary?.status).to.equal('CANCELLED');
      expect(exportedPrCanary?.for).to.deep.equal(REDACTED_USER);
      const exportedPrOrgan = body.createdPaymentRequests.find((pr) => pr.uuid === prForOrgan.id);
      expect(exportedPrOrgan?.for.id).to.equal(ctx.organ.id);

      // Clean up canary fixtures so other tests in this suite stay isolated.
      await AuditLogEntry.delete({ id: subjectAudit.id });
      await AuditLogEntry.delete({ id: canaryAudit.id });
      await PaymentRequest.delete({ id: prForCanary.id });
      await PaymentRequest.delete({ id: prForOrgan.id });
      await PaymentRequest.delete({ id: prForSelf.id });
      await PaymentRequest.delete({ id: cancelledPr.id });
      await PaymentRequest.delete({ id: pendingPr.id });
      await InvoiceStatus.delete({ invoice: { id: invoice.id } });
      await Invoice.delete({ id: invoice.id });
      await Transfer.delete({ id: invoiceTransfer.id });
      await SellerPayout.delete({ id: sellerPayout.id });
      await Transfer.delete({ id: sellerPayoutTransfer.id });
      await Transfer.delete({ id: fromCanary.id });
      await Transfer.delete({ id: toCanary.id });
      await Transfer.delete({ id: exportedPrTransfer.id });
      await PaymentRequest.delete({ id: paymentRequest.id });
      await PayoutRequestStatus.delete({ payoutRequest: { id: payoutRequest.id } });
      await PayoutRequest.delete({ id: payoutRequest.id });
      await Transaction.delete({ id: createdTx.id });
      await Transaction.delete({ id: tx.id });
      await WrappedOrganMember.delete({ userId: subject.id });
      await Wrapped.delete({ userId: subject.id });
      await OrganMembership.delete({ userId: subject.id });
      await MemberUser.delete({ userId: canary.id });
      await User.delete({ id: subject.id });
      await User.delete({ id: canary.id });
    });
  });

  describe('PATCH /users/:id/settings themeChoice', () => {
    afterEach(async () => {
      await UserSetting.delete({ userId: ctx.users[0].id });
    });

    it('should default to auto', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.themeChoice).to.deep.equal({ mode: 'auto' });
    });

    it('should store an organ choice', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ themeChoice: { mode: 'organ', organId: ctx.organ.id } });

      expect(res.status).to.equal(200);
      expect(res.body.themeChoice).to.deep.equal({ mode: 'organ', organId: ctx.organ.id });
    });

    it('should drop organId when the mode is not organ', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ themeChoice: { mode: 'default', organId: ctx.organ.id } });

      expect(res.status).to.equal(200);
      expect(res.body.themeChoice).to.deep.equal({ mode: 'default' });
    });

    it('should return HTTP 400 for an organ choice without organId', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ themeChoice: { mode: 'organ' } });

      expect(res.status).to.equal(400);
    });

    it('should return HTTP 400 for a non-positive organId', async () => {
      for (const organId of [0, -1]) {
        const res = await request(ctx.app)
          .patch(`/users/${ctx.users[0].id}/settings`)
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .send({ themeChoice: { mode: 'organ', organId } });

        expect(res.status).to.equal(400);
      }
    });

    it('should return HTTP 400 when themeChoice is null', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ themeChoice: null });

      expect(res.status).to.equal(400);
      expect(await UserSetting.count({ where: { userId: ctx.users[0].id, key: 'themeChoice' } })).to.equal(0);
    });

    it('should return HTTP 400 for an unknown mode', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ themeChoice: { mode: 'beta' } });

      expect(res.status).to.equal(400);
    });

    it('should keep dashboardTheme untouched for the legacy dashboard', async () => {
      await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ dashboardTheme: { organId: 1, organName: 'Legacy' } });

      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ themeChoice: { mode: 'auto' } });

      expect(res.status).to.equal(200);
      expect(res.body.dashboardTheme).to.deep.equal({ organId: 1, organName: 'Legacy' });
    });
  });

  async function organMemberToken(): Promise<string> {
    const member = await User.save(Object.assign(new User(), {
      firstName: 'Organ', lastName: 'Member', type: UserType.MEMBER, active: true, tosRequired: false,
    } as User));
    return signTokenFor(member, ctx.tokenHandler, 'nonce', [ctx.organ]);
  }

  describe('GET /users/:id/organ-settings', () => {
    afterEach(async () => {
      await OrganSetting.clear();
    });

    it('should return HTTP 200 and the defaults for an organ', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ theme: null, themeTier: 'committee' });
      expect(ctx.specification.validateModel('OrganSettingsResponse', res.body, false, true).valid).to.be.true;
    });

    it('should return HTTP 403 for a member of the organ', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${await organMemberToken()}`);

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 400 for a user that is not an organ', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
    });

    it('should return HTTP 404 for a user that does not exist', async () => {
      const res = await request(ctx.app)
        .get('/users/99999/organ-settings')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
    });

    it('should return HTTP 404 for a soft-deleted organ', async () => {
      const deletedOrgan = await User.save(Object.assign(new User(), {
        firstName: 'Deleted Organ', lastName: '', type: UserType.ORGAN, active: false, deleted: true, tosRequired: false,
      } as User));

      const res = await request(ctx.app)
        .get(`/users/${deletedOrgan.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      await User.delete({ id: deletedOrgan.id });
    });

    it('should return HTTP 404 for a point of sale user', async () => {
      const posUser = await User.save(Object.assign(new User(), {
        firstName: 'POS', lastName: '', type: UserType.POINT_OF_SALE, active: true, tosRequired: false,
      } as User));

      const res = await request(ctx.app)
        .get(`/users/${posUser.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      await User.delete({ id: posUser.id });
    });
  });

  describe('PATCH /users/:id/organ-settings', () => {
    afterEach(async () => {
      await OrganSetting.clear();
    });

    it('should return HTTP 200 and update the theme and tier', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ theme: 'ivv-navy', themeTier: 'fraternity' });

      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ theme: 'ivv-navy', themeTier: 'fraternity' });
      expect(await new OrganSettingsStore().getAllSettings(ctx.organ.id))
        .to.deep.equal({ theme: 'ivv-navy', themeTier: 'fraternity' });
    });

    it('should record the organ settings change in the audit log', async () => {
      const filter = {
        action: AuditAction.ORGAN_UPDATE_SETTINGS,
        entityType: AuditEntityType.USER,
        entityId: String(ctx.organ.id),
      };
      const before = await AuditLogEntry.count({ where: filter });
      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ theme: 'ivv-navy' });
      expect(res.status).to.equal(200);

      const entries = await AuditLogEntry.find({ where: filter, order: { id: 'DESC' } });
      expect(entries).to.have.length(before + 1);
      expect(entries[0].actor.id).to.equal(ctx.users[6].id);
      expect(entries[0].changes).to.have.property('theme');

      const unchanged = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ theme: 'ivv-navy' });
      expect(unchanged.status).to.equal(200);
      expect(await AuditLogEntry.count({ where: filter })).to.equal(before + 1);
    });

    it('should remove the theme when set to null', async () => {
      await new OrganSettingsStore().setSettings(ctx.organ.id, { theme: 'ivv-navy' }, ctx.users[6]);

      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ theme: null });

      expect(res.status).to.equal(200);
      expect(res.body.theme).to.be.null;
    });

    it('should reset themeTier to committee when set to null', async () => {
      await new OrganSettingsStore().setSettings(ctx.organ.id, { themeTier: 'fraternity' }, ctx.users[6]);

      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ themeTier: null });

      expect(res.status).to.equal(200);
      expect(res.body.themeTier).to.equal('committee');
      expect(await OrganSetting.count({ where: { organId: ctx.organ.id, key: 'themeTier' } })).to.equal(0);
    });

    it('should return HTTP 400 for a theme key that is not a slug', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ theme: 'Grolsch Green' });

      expect(res.status).to.equal(400);
    });

    it('should return HTTP 400 for an unknown tier', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ themeTier: 'board' });

      expect(res.status).to.equal(400);
    });

    it('should return HTTP 400 for a user that is not an organ', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.users[0].id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ theme: 'ivv-navy' });

      expect(res.status).to.equal(400);
    });

    it('should return HTTP 403 for a member of the organ', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${await organMemberToken()}`)
        .send({ theme: 'ivv-navy' });

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 403 for a regular user', async () => {
      const res = await request(ctx.app)
        .patch(`/users/${ctx.organ.id}/organ-settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ theme: 'ivv-navy' });

      expect(res.status).to.equal(403);
    });
  });

  describe('GET /users/:id/settings', () => {
    it('should return HTTP 200 and all user settings with defaults', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('betaEnabled');
      expect(res.body).to.have.property('dashboardTheme');
      if ('language' in res.body) {
        expect(res.body.language).to.be.undefined;
      }
      expect(res.body.betaEnabled).to.equal(false);
      expect(res.body.dashboardTheme).to.be.null;
    });

    it('should return HTTP 200 with updated settings', async () => {
      const user = ctx.users[0];
      if (!user) return;

      await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ betaEnabled: true, language: 'nl-NL' });

      const res = await request(ctx.app)
        .get(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.betaEnabled).to.equal(true);
      expect(res.body.language).to.equal('nl-NL');
    });

    it('should return HTTP 404 if user does not exist', async () => {
      const nonExistentId = 99999;
      const res = await request(ctx.app)
        .get(`/users/${nonExistentId}/settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    });

    it('should return HTTP 403 if user tries to access another user\'s settings', async () => {
      const otherUser = ctx.users[1];
      if (!otherUser) return;

      const res = await request(ctx.app)
        .get(`/users/${otherUser.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 200 if admin accesses any user\'s settings', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .get(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('betaEnabled');
      expect(res.body).to.have.property('dashboardTheme');
      expect(res.body).to.have.property('language');
    });
  });

  describe('PATCH /users/:id/settings', () => {
    it('should return HTTP 200 and update a single setting', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ betaEnabled: true });

      expect(res.status).to.equal(200);
      expect(res.body.betaEnabled).to.equal(true);
      expect(res.body.dashboardTheme).to.be.null;
    });

    it('should record settings changes in the audit log', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const userToken = await signTokenFor(user, ctx.tokenHandler);
        const res = await request(ctx.app)
          .patch(`/users/${user.id}/settings`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ betaEnabled: true });
        expect(res.status).to.equal(200);

        const entry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_UPDATE_SETTINGS,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(user.id);
        expect(entry.changes).to.have.property('betaEnabled');

        const unchanged = await request(ctx.app)
          .patch(`/users/${user.id}/settings`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ betaEnabled: true });
        expect(unchanged.status).to.equal(200);
        expect(await AuditLogEntry.count({
          where: {
            action: AuditAction.USER_UPDATE_SETTINGS,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        })).to.equal(1);
      });
    });

    it('should return HTTP 200 and update multiple settings', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({
          betaEnabled: true,
          language: 'nl-NL',
          dashboardTheme: { organId: 1, organName: 'Test Organ' },
        });

      expect(res.status).to.equal(200);
      expect(res.body.betaEnabled).to.equal(true);
      expect(res.body.language).to.equal('nl-NL');
      expect(res.body.dashboardTheme).to.deep.equal({ organId: 1, organName: 'Test Organ' });
    });

    it('should return HTTP 200 and persist settings', async () => {
      const user = ctx.users[0];
      if (!user) return;

      await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ betaEnabled: true, language: 'en-US' });

      const res = await request(ctx.app)
        .get(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.betaEnabled).to.equal(true);
      expect(res.body.language).to.equal('en-US');
    });

    it('should return HTTP 200 and handle partial updates', async () => {
      const user = ctx.users[0];
      if (!user) return;

      await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ betaEnabled: true, language: 'nl-NL' });

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ language: 'en-US' });

      expect(res.status).to.equal(200);
      expect(res.body.betaEnabled).to.equal(true);
      expect(res.body.language).to.equal('en-US');
    });

    it('should return HTTP 200 and handle null dashboardTheme', async () => {
      const user = ctx.users[0];
      if (!user) return;

      await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ dashboardTheme: { organId: 1, organName: 'Test' } });

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ dashboardTheme: null });

      expect(res.status).to.equal(200);
      expect(res.body.dashboardTheme).to.be.null;
    });

    it('should return HTTP 404 if user does not exist', async () => {
      const nonExistentId = 99999;
      const res = await request(ctx.app)
        .patch(`/users/${nonExistentId}/settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ betaEnabled: true });

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    });

    it('should return HTTP 403 if user tries to update another user\'s settings', async () => {
      const otherUser = ctx.users[1];
      if (!otherUser) return;

      const res = await request(ctx.app)
        .patch(`/users/${otherUser.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ betaEnabled: true });

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 200 if admin updates any user\'s settings', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ betaEnabled: true, language: 'en-US' });

      expect(res.status).to.equal(200);
      expect(res.body.betaEnabled).to.equal(true);
      expect(res.body.language).to.equal('en-US');
    });

    it('should validate request body against specification', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ invalidField: 'value' });

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('valid');
      expect(res.body.valid).to.equal(false);
    });

    it('should return HTTP 400 for an unsupported language', async () => {
      const user = ctx.users[0];
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/settings`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ language: 'de-DE' });

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('valid');
      expect(res.body.valid).to.equal(false);
    });
  });

  describe('PATCH /users/:id/user-type', () => {
    it('should return HTTP 200 and update user type', async () => {
      const user = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: 'MEMBER' });

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('type');
      expect(res.body.type).to.equal(UserType.MEMBER);
    });

    it('should return HTTP 404 if user does not exist', async () => {
      const nonExistentId = 99999;

      const res = await request(ctx.app)
        .patch(`/users/${nonExistentId}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: 'MEMBER' });

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    });

    it('should return HTTP 403 if user has insufficient permissions', async () => {
      const user = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ userType: 'MEMBER' });

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 400 if user is of invalid type', async () => {
      const user = ctx.users.find((u) => u.type === UserType.ORGAN);
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: 'MEMBER' });

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_USER_TYPE_CHANGE',
        message: 'It is not possible to change the user type for users of this type.',
      });
    });

    it('should return HTTP 400 if trying to update to invalid type', async () => {
      const user = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: 'Organ' });

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_USER_TYPE_CHANGE');
      expect(res.body.message).to.contain('User type can only be changed to [');
    });

    it('should return HTTP 409 if user is already of type', async () => {
      const user = ctx.users.find((u) => u.type === UserType.MEMBER);
      if (!user) return;

      const res = await request(ctx.app)
        .patch(`/users/${user.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: 'MEMBER' });

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'USER_ALREADY_HAS_TYPE',
        message: 'User is already of this type.',
      });
    });

    it('should return HTTP 409 if user has no email set', async () => {
      const user = await User.save({
        firstName: 'NoEmail',
        lastName: 'Local',
        type: UserType.LOCAL_USER,
        email: '',
        active: true,
        tosRequired: true,
      } as User);

      try {
        const res = await request(ctx.app)
          .patch(`/users/${user.id}/user-type`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ userType: 'MEMBER' });

        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'MISSING_EMAIL',
          message: 'Cannot change user type of user without email.',
        });
      } finally {
        await User.delete(user.id);
      }
    });

    it('should return HTTP 409 if the user has no memberId', async () => {
      const user = await User.save({
        firstName: 'NoMemberId',
        lastName: 'Local',
        type: UserType.LOCAL_USER,
        email: 'no-member-id@example.test',
        active: true,
        tosRequired: true,
      } as User);

      try {
        const res = await request(ctx.app)
          .patch(`/users/${user.id}/user-type`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ userType: 'MEMBER' });

        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'MISSING_MEMBER_ID',
          message: 'Cannot change to MEMBER since no memberId is associated to this user.',
        });
      } finally {
        await User.delete(user.id);
      }
    });

    it('should return HTTP 409 when converting a member to LOCAL_USER if email is already used by a local account', async () => {
      await User.save({
        firstName: 'ExistingLocal',
        email: 'convert-conflict@gewis.nl',
        type: UserType.LOCAL_ADMIN,
        active: true,
        tosRequired: true,
      } as User);
      const member = await User.save({
        firstName: 'ConvertMember',
        email: 'Convert-Conflict@GEWIS.nl',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
      } as User);

      const res = await request(ctx.app)
        .patch(`/users/${member.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: UserType.LOCAL_USER });
      expect(res.status).to.equal(409);
    });

    it('should record the type change and removed local authenticator', async () => {
      const target = await User.save(Object.assign(new User(), {
        firstName: 'AuditType',
        lastName: 'Local',
        email: 'audit-user-type@local.com',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User));
      await MemberUser.save(Object.assign(new MemberUser(), {
        userId: target.id,
        user: target,
        memberId: 987001,
      }));
      await LocalAuthenticator.save(Object.assign(new LocalAuthenticator(), {
        userId: target.id,
        user: target,
        hash: 'audit-local-hash',
      }));
      const res = await request(ctx.app)
        .patch(`/users/${target.id}/user-type`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userType: 'MEMBER' });
      expect(res.status).to.equal(200);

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
      expect(entries[0].actor.id).to.equal(ctx.users[6].id);
      expect(entries[0].changes).to.deep.equal({
        type: { before: 'LOCAL_USER', after: 'MEMBER' },
      });
      expect(entries[1].changes).to.deep.equal({ authenticator: 'local' });
    });
  });

  describe('GET /users/recently-charged', () => {
    async function chargeBuyers(cashier: User, buyers: User[]): Promise<number[]> {
      const pointOfSale = await PointOfSaleRevision.findOneOrFail({ where: { useAuthentication: true } });
      const transactions = await AppDataSource.manager.save(Transaction, buyers.map((from) => (
        Object.assign(new Transaction(), { from, createdBy: cashier, pointOfSale, subTransactions: [] })
      )));
      return transactions.map((t) => t.id);
    }

    it('should return 200 with the paginated envelope for admin token', async () => {
      const res = await request(ctx.app)
        .get('/users/recently-charged')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.records).to.be.an('array');
      expect(res.body._pagination).to.include({
        take: defaultPagination(),
        skip: 0,
      });
    });

    it('should return 403 for a caller that may not charge others', async () => {
      const res = await request(ctx.app)
        .get('/users/recently-charged')
        .set('Authorization', `Bearer ${ctx.posToken}`);
      expect(res.status).to.equal(403);
    });

    it('should show an ordinary member only what is needed to pick a buyer', async () => {
      await inUserContext(await (await UserFactory()).clone(3), async (member: User, accepted: User, notAccepted: User) => {
        let transactionIds: number[] = [];
        try {
          await TermsOfServiceAcceptance.delete({ userId: notAccepted.id });
          transactionIds = await chargeBuyers(member, [accepted, notAccepted]);

          const res = await request(ctx.app)
            .get('/users/recently-charged')
            .set('Authorization', `Bearer ${await signTokenFor(member, ctx.tokenHandler)}`);
          expect(res.status).to.equal(200);
          expect(ctx.specification.validateModel('PaginatedUserSearchResponse', res.body, false, true).valid)
            .to.be.true;

          const records = res.body.records as UserSearchResponse[];
          expect(new Map(records.map((u) => [u.id, u.acceptedToS]))).to.deep.equal(new Map([
            [accepted.id, TermsOfServiceStatus.ACCEPTED],
            [notAccepted.id, TermsOfServiceStatus.NOT_ACCEPTED],
          ]));
          records.forEach((u) => expect(u).to.not.have.any.keys(
            'email', 'canGoIntoDebt', 'expiryDate', 'extensiveDataProcessing', 'latestTransaction',
          ));
        } finally {
          if (transactionIds.length > 0) await AppDataSource.manager.delete(Transaction, transactionIds);
        }
      });
    });

    it('should return 400 for invalid take parameter', async () => {
      const res = await request(ctx.app)
        .get('/users/recently-charged?take=notanumber')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });

    it('should respect the take query parameter', async () => {
      const res = await request(ctx.app)
        .get('/users/recently-charged?take=1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body.records as UserResponse[]).length).to.be.at.most(1);
    });

    it('should paginate recently charged users and return the full count', async () => {
      let transactionIds: number[] = [];
      await inUserContext(await (await UserFactory()).clone(4), async (cashier: User, ...buyers: User[]) => {
        const cashierToken = await signTokenFor(cashier, ctx.tokenHandler);
        try {
          transactionIds = await chargeBuyers(cashier, buyers);

          const fullRes = await request(ctx.app)
            .get('/users/recently-charged')
            .query({ take: 500 })
            .set('Authorization', `Bearer ${cashierToken}`);
          expect(fullRes.status).to.equal(200);
          const all = fullRes.body.records as UserResponse[];
          expect(all).to.have.lengthOf(3);

          const res = await request(ctx.app)
            .get('/users/recently-charged')
            .query({ take: 1, skip: 1 })
            .set('Authorization', `Bearer ${cashierToken}`);
          expect(res.status).to.equal(200);
          expect(res.body.records).to.deep.equal(all.slice(1, 2));
          expect(res.body._pagination).to.deep.equal({ take: 1, skip: 1, count: 3 });
        } finally {
          if (transactionIds.length > 0) await AppDataSource.manager.delete(Transaction, transactionIds);
        }
      });
    });

    it('should exclude deleted buyers from records and count', async () => {
      let transactionIds: number[] = [];
      await inUserContext(await (await UserFactory()).clone(3), async (cashier: User, kept: User, deleted: User) => {
        const cashierToken = await signTokenFor(cashier, ctx.tokenHandler);
        try {
          transactionIds = await chargeBuyers(cashier, [kept, deleted]);
          await User.update(deleted.id, { deleted: true });

          const res = await request(ctx.app)
            .get('/users/recently-charged')
            .set('Authorization', `Bearer ${cashierToken}`);
          expect(res.status).to.equal(200);
          expect((res.body.records as UserResponse[]).map((u) => u.id)).to.deep.equal([kept.id]);
          expect(res.body._pagination.count).to.equal(1);
        } finally {
          await User.update(deleted.id, { deleted: false });
          if (transactionIds.length > 0) await AppDataSource.manager.delete(Transaction, transactionIds);
        }
      });
    });
  });

  describe('point of sale and deleted users', () => {
    const getPosUser = () => User.findOne({ where: { type: UserType.POINT_OF_SALE, deleted: false } });

    it('DELETE /users/:id should return 404 and keep a point of sale user', async () => {
      const posUser = await getPosUser();
      const res = await request(ctx.app)
        .delete(`/users/${posUser.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);

      const reloaded = await User.findOne({ where: { id: posUser.id } });
      expect(reloaded.deleted).to.be.false;
      expect(reloaded.active).to.be.true;
    });
    it('PUT /users/:id/authenticators/pin should return 404 for a point of sale user', async () => {
      const posUser = await getPosUser();
      const res = await request(ctx.app)
        .put(`/users/${posUser.id}/authenticators/pin`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ pin: '1000' } as UpdatePinRequest);
      expect(res.status).to.equal(404);
    });
    it('GET /users/:id/transactions should still return the history of a deleted user', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.deletedUser.id}/transactions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
    });
  });

  describe('Lesser token restrictions', () => {
    /**
     * Signs a lesser (posId) token for the given user id with roles that pass the
     * RBAC policies, so the restriction middleware behaviour is exercised in
     * isolation from authorization. The payload is a plain object: signToken
     * JSON-stringifies it, and a loaded User entity can carry circular
     * relations (e.g. currentFines) at this point in the suite.
     */
    const lesserToken = (userId: number): Promise<string> => ctx.tokenHandler.signToken(
      { user: { id: userId } as User, roles: ['Super admin'], acceptedToS: TermsOfServiceStatus.ACCEPTED, posId: 1 },
      '39',
    );

    describe('GET /users/:id/quick-buy', () => {
      const getQuickBuy = (token: string, userId: number, query: object = { pointOfSaleId: 1 }) => request(ctx.app)
        .get(`/users/${userId}/quick-buy`)
        .query(query)
        .set('Authorization', `Bearer ${token}`);

      it('should return the dock to the user who signed in at the point of sale', async () => {
        const { id } = await User.save({
          firstName: 'Active', type: UserType.MEMBER, active: true, tosRequired: false,
        } as User);
        const res = await getQuickBuy(await lesserToken(id), id);

        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel('QuickBuyResponse', res.body, false, true).valid).to.be.true;
      });

      it('should refuse a full token, the till token, another user and another point of sale', async () => {
        const [user, other] = ctx.users;
        const token = await lesserToken(user.id);

        const adminForOther = await getQuickBuy(ctx.adminToken, user.id);
        expect(adminForOther.status).to.equal(403);
        expect(adminForOther.body.code).to.equal('QUICK_BUY_FORBIDDEN');
        const fullOwn = await getQuickBuy(ctx.adminToken, ctx.users[6].id);
        expect(fullOwn.status).to.equal(403);
        expect(fullOwn.body.code).to.equal('QUICK_BUY_FORBIDDEN');
        const tillToken = await getQuickBuy(ctx.posToken, user.id);
        expect(tillToken.status).to.equal(403);
        const otherUser = await getQuickBuy(token, other.id);
        expect(otherUser.status).to.equal(403);
        expect(otherUser.body.code).to.equal('LESSER_TOKEN_OWN_ONLY');
        const otherTill = await getQuickBuy(token, user.id, { pointOfSaleId: 2 });
        expect(otherTill.status).to.equal(403);
        expect(otherTill.body.code).to.equal('QUICK_BUY_FORBIDDEN');
      });

      it('should refuse an inactive user', async () => {
        const { id } = await User.save({
          firstName: 'Inactive', type: UserType.MEMBER, active: false, tosRequired: false,
        } as User);
        const res = await getQuickBuy(await lesserToken(id), id);

        expect(res.status).to.equal(403);
        expect(res.body.code).to.equal('QUICK_BUY_FORBIDDEN');
      });

      it('should require a valid point of sale', async () => {
        const { id } = ctx.users[0];
        const token = await lesserToken(id);

        expect((await getQuickBuy(token, id, {})).status).to.equal(400);
        expect((await getQuickBuy(token, id, { pointOfSaleId: 'bar' })).status).to.equal(400);
      });
    });

    it('should reject lesser tokens on the PIN reset endpoint', async () => {
      const token = await lesserToken(ctx.users[0].id);
      const res = await request(ctx.app)
        .put(`/users/${ctx.users[1].id}/authenticators/pin`)
        .set('Authorization', `Bearer ${token}`)
        .send({ pin: '1000' } as UpdatePinRequest);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_FORBIDDEN',
        message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      });
    });

    it('should reject lesser tokens on the key reset endpoint', async () => {
      const token = await lesserToken(ctx.users[0].id);
      const res = await request(ctx.app)
        .post(`/users/${ctx.users[1].id}/authenticators/key`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_FORBIDDEN',
        message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      });
    });

    it('should reject lesser tokens on the local password endpoint', async () => {
      const token = await lesserToken(ctx.users[0].id);
      const res = await request(ctx.app)
        .put(`/users/${ctx.users[1].id}/authenticators/local`)
        .set('Authorization', `Bearer ${token}`)
        .send({ password: 'P4ssword1!@' } as UpdateLocalRequest);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_FORBIDDEN',
        message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      });
    });

    it('should allow lesser tokens for their own account on GET /users/{id}/transactions', async () => {
      const token = await lesserToken(ctx.users[0].id);
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/transactions`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });

    it('should allow lesser tokens with includeProducts for their own account', async () => {
      const token = await lesserToken(ctx.users[0].id);
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[0].id}/transactions`)
        .query({ includeProducts: true })
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
      (res.body.records as BaseTransactionResponse[]).forEach((record) => {
        expect(record.subTransactions).to.be.an('array');
      });
    });

    it('should reject lesser tokens for another account on GET /users/{id}/transactions', async () => {
      const token = await lesserToken(ctx.users[0].id);
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[1].id}/transactions`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_OWN_ONLY',
        message: 'You have a lesser token, but this endpoint only accepts requests for your own account.',
      });
    });

    it('should allow full tokens for another account on GET /users/{id}/transactions', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.users[1].id}/transactions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
    });
  });

  describe('GET /users search by GEWIS member ID', () => {
    let memberExact: User;
    let memberPrefix: User;
    let memberNonPrefix: User;
    let localUser: User;

    beforeAll(async () => {
      memberExact = await User.save(Object.assign(new User(), {
        firstName: 'CtrlMemberOne',
        lastName: 'SearchTest',
        email: 'ctrl.member1@example.test',
        type: UserType.MEMBER,
        active: true,
        deleted: false,
      }));
      await MemberUser.save(Object.assign(new MemberUser(), {
        userId: memberExact.id,
        user: memberExact,
        memberId: 4201,
      }));

      memberPrefix = await User.save(Object.assign(new User(), {
        firstName: 'CtrlMemberTwo',
        lastName: 'SearchTest',
        email: 'ctrl.member2@example.test',
        type: UserType.MEMBER,
        active: true,
        deleted: false,
      }));
      await MemberUser.save(Object.assign(new MemberUser(), {
        userId: memberPrefix.id,
        user: memberPrefix,
        memberId: 4209,
      }));

      memberNonPrefix = await User.save(Object.assign(new User(), {
        firstName: 'CtrlMemberThree',
        lastName: 'SearchTest',
        email: 'ctrl.member3@example.test',
        type: UserType.MEMBER,
        active: true,
        deleted: false,
      }));
      await MemberUser.save(Object.assign(new MemberUser(), {
        userId: memberNonPrefix.id,
        user: memberNonPrefix,
        memberId: 14201,
      }));

      localUser = await User.save(Object.assign(new User(), {
        firstName: 'CtrlLocalUser',
        lastName: 'SearchTest',
        email: 'ctrl.local@example.test',
        type: UserType.LOCAL_USER,
        active: true,
        deleted: false,
      }));
    });

    afterAll(async () => {
      await MemberUser.delete([memberExact.id, memberPrefix.id, memberNonPrefix.id]);
      await User.delete([memberExact.id, memberPrefix.id, memberNonPrefix.id, localUser.id]);
    });

    it('should return matching member for exact numeric GEWIS ID', async () => {
      const res = await request(ctx.app)
        .get('/users')
        .query({ search: '4201', take: 100 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const ids = (res.body.records as UserResponse[]).map((u) => u.id);
      expect(ids).to.include(memberExact.id);
      expect(ids).to.not.include(memberPrefix.id);
      expect(ids).to.not.include(memberNonPrefix.id);
      expect(ids).to.not.include(localUser.id);
    });

    it('should return matching member for lowercase and uppercase m-number', async () => {
      for (const query of ['m4201', 'M4201']) {
        const res = await request(ctx.app)
          .get('/users')
          .query({ search: query, take: 100 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const ids = (res.body.records as UserResponse[]).map((u) => u.id);
        expect(ids).to.include(memberExact.id);
        expect(ids).to.not.include(memberPrefix.id);
        expect(ids).to.not.include(memberNonPrefix.id);
        expect(ids).to.not.include(localUser.id);
      }
    });

    it('should return matching members for numeric and m-prefixed GEWIS ID prefixes', async () => {
      for (const query of ['420', 'm42']) {
        const res = await request(ctx.app)
          .get('/users')
          .query({ search: query, take: 100 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const ids = (res.body.records as UserResponse[]).map((u) => u.id);
        expect(ids).to.include(memberExact.id);
        expect(ids).to.include(memberPrefix.id);
        expect(ids).to.not.include(memberNonPrefix.id);
        expect(ids).to.not.include(localUser.id);
      }
    });
  });
});
