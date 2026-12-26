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
import sinon from 'sinon';
import User, { UserType } from '../../../src/entity/user/user';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import PayoutRequestService, { PayoutRequestFilters } from '../../../src/service/payout-request-service';
import PayoutRequestStatus, { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import PayoutRequestRequest from '../../../src/controller/request/payout-request-request';
import { DineroObject } from '../../../src/controller/response/dinero-object';
import Transfer from '../../../src/entity/transactions/transfer';
import { truncateAllTables } from '../../helpers/database-helpers';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import AuditService from '../../../src/service/audit-service';
import BalanceService from '../../../src/service/balance-service';
import TransferService from '../../../src/service/transfer-service';
import { PayoutRequestSeeder, UserSeeder } from '../../seed';
import {
  CloseAccountNotAllowedError, ConflictError, InsufficientBalanceError, InvalidInputError, InvalidStateTransitionError, NotFoundError,
  OpenDepositsError, OpenPayoutRequestError, PayoutAmountChangedError,
} from '../../../src/errors';
import { acceptCurrentTos, UserFactory } from '../../helpers/user-factory';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import { toMySQLString } from '../../../src/helpers/timestamps';
import UserService, { AcceptTosResult } from '../../../src/service/user-service';
import TermsOfServiceService from '../../../src/service/terms-of-service-service';
import UserDataExportService from '../../../src/service/user-data-export-service';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import { StripeClientStubs, stubStripeClient } from '../../helpers/stripe-helpers';
import Task from '../../../src/entity/task';
import TaskRunner from '../../../src/workers/task-runner';
import Mailer from '../../../src/mailer';
import MailMessage, { Language } from '../../../src/mailer/mail-message';
import Notifier from '../../../src/notifications';
import UserSettingsStore from '../../../src/user-settings/user-settings-store';

describe('PayoutRequestService', () => {
  let ctx: {
    connection: DataSource,
    users: User[],
    payoutRequests: PayoutRequest[],
    dineroTransformer: DineroTransformer,
  };

  async function memberWithBalance(amount: number): Promise<User> {
    return (await (await UserFactory()).addBalance(amount)).get();
  }

  const euros = (amount: number): DineroObject => ({ amount, currency: 'EUR', precision: 2 });

  async function balanceOf(userId: number): Promise<DineroObject> {
    return (await new BalanceService().getBalance(userId)).amount;
  }

  function getValidPayoutRequest(id: number): PayoutRequestRequest {
    return {
      bankAccountNumber: 'NL22 ABNA 0528195913',
      bankAccountName: 'Studievereniging GEWIS',
      forId: id,
    };
  }

  /** A member with the given balance and a waiting request for it. */
  async function memberWithRequest(balance: number): Promise<{ requester: User, id: number }> {
    const requester = await memberWithBalance(balance);
    const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester);
    return { requester, id };
  }

  /** A member with the given balance who still has to accept the current terms of service. */
  async function declinerWithBalance(amount: number, fields: Partial<User> = {}): Promise<User> {
    const user = await User.save({
      firstName: 'Declines', lastName: 'Tos', type: UserType.MEMBER, active: true, tosRequired: true, canGoIntoDebt: true, ...fields,
    } as User);
    await generateBalance(amount, user.id);
    return user;
  }

  const closing = (id: number): PayoutRequestRequest => ({ ...getValidPayoutRequest(id), closeAccount: true });

  /** Like {@link declinerWithBalance}, with a waiting request that closes the account. */
  async function declinerWithRequest(balance: number, fields: Partial<User> = {}): Promise<{ requester: User, id: number }> {
    const requester = await declinerWithBalance(balance, fields);
    const { id } = await new PayoutRequestService().createPayoutRequest(closing(requester.id), requester);
    return { requester, id };
  }

  const statesOf = async (id: number) => (await new PayoutRequestService().getSinglePayoutRequest(id))
    .payoutRequestStatus.map(({ state }) => state);

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { payoutRequests } = await new PayoutRequestSeeder().seed(users);

    const dineroTransformer = DineroTransformer.Instance;

    ctx = {
      connection,
      users,
      payoutRequests,
      dineroTransformer,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getPayoutRequests', () => {
    it('should return all payout requests', async () => {
      const [records, count] = await new PayoutRequestService().getPayoutRequests({});

      expect(records.length).to.equal(ctx.payoutRequests.length);

      const ids = ctx.payoutRequests.map((req) => req.id);
      records.forEach((req) => {
        expect(ids).to.include(req.id);
      });

      expect(count).to.equal(ctx.payoutRequests.length);
    });

    it('should return payout request with specific ID', async () => {
      const { id } = ctx.payoutRequests[0];
      const [records] = await new PayoutRequestService().getPayoutRequests({ id });

      expect(records.length).to.equal(1);
      expect(records[0].id).to.equal(id);
    });

    it('should return all payout requests with specific requested by id', async () => {
      const requestedById = ctx.payoutRequests[0].requestedBy.id;
      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => req.requestedBy.id === requestedById);
      const ids = actualPayoutRequests.map((req) => req.id);

      const [records] = await new PayoutRequestService().getPayoutRequests({ requestedById });

      expect(records.length).to.equal(actualPayoutRequests.length);
      records.forEach((req) => {
        expect(ids).to.include(req.id);
      });
    });

    it('should return all payout requests with specific approved by id', async () => {
      const approvedById = ctx.payoutRequests
        .find((req) => req.approvedBy !== undefined).approvedBy.id;
      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => req.approvedBy !== undefined && req.approvedBy.id === approvedById);
      const ids = actualPayoutRequests.map((req) => req.id);

      const [records] = await new PayoutRequestService().getPayoutRequests({ approvedById });

      expect(records.length).to.equal(actualPayoutRequests.length);
      records.forEach((req) => {
        expect(ids).to.include(req.id);
      });
    });

    const testPayoutRequestsWithState = async (status: PayoutRequestState[]) => {
      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => {
          if (req.payoutRequestStatus.length === 0) return false;
          return status.includes(req.payoutRequestStatus
            .sort((a, b) => (
              a.createdAt.getTime() < b.createdAt.getTime() ? 1 : -1))[0].state);
        });
      const ids = actualPayoutRequests.map((req) => req.id);

      const [records] = await new PayoutRequestService().getPayoutRequests({ status });

      expect(records.length).to.equal(actualPayoutRequests.length);
      records.forEach((req) => {
        expect(ids).to.include(req.id);
        const latestStatus = req.payoutRequestStatus
          .sort((a, b) => (a.createdAt.getTime() < b.createdAt.getTime() ? 1 : -1))[0].state;
        expect(status).to.include(latestStatus);
      });
    };

    it('should return all payout requests with CREATED status', async () => {
      await testPayoutRequestsWithState([PayoutRequestState.CREATED]);
    });

    it('should return all payout requests with APPROVED status', async () => {
      await testPayoutRequestsWithState([PayoutRequestState.APPROVED]);
    });

    it('should return all payout requests with DENIED status', async () => {
      await testPayoutRequestsWithState([PayoutRequestState.DENIED]);
    });

    it('should return all payout requests with CANCELLED status', async () => {
      await testPayoutRequestsWithState([PayoutRequestState.CANCELLED]);
    });

    it('should return all payout requests with APPROVED or DENIED status', async () => {
      await testPayoutRequestsWithState([PayoutRequestState.APPROVED, PayoutRequestState.DENIED]);
    });

    it('should filter on one latest status when two statuses share a timestamp', async () => {
      const requester = await memberWithBalance(500);
      const request = await new PayoutRequestService()
        .createPayoutRequest(getValidPayoutRequest(requester.id), requester);
      await PayoutRequestStatus.save(Object.assign(new PayoutRequestStatus(), {
        payoutRequest: request, state: PayoutRequestState.CANCELLED,
      }));
      // Give both statuses the same timestamp, as MariaDB's second precision can. Raw SQL,
      // since TypeORM skips createdAt on update and formats it differently on insert.
      const [{ createdAt }] = await AppDataSource.query(
        'SELECT MIN(createdAt) AS createdAt FROM payout_request_status WHERE payoutRequestId = ?', [request.id]);
      await AppDataSource.query('UPDATE payout_request_status SET createdAt = ? WHERE payoutRequestId = ?', [createdAt, request.id]);

      const ids = async (status: PayoutRequestState) => (await new PayoutRequestService()
        .getPayoutRequests({ id: request.id, status: [status] }))[0].map((r) => r.id);
      expect(await ids(PayoutRequestState.CANCELLED)).to.deep.equal([request.id]);
      expect(await ids(PayoutRequestState.CREATED)).to.deep.equal([]);
    });

    it('should return the latest status in asBasePayoutRequestResponse regardless of order', () => {
      const baseDate = new Date('2026-01-01T12:00:00Z');
      const newerDate = new Date('2026-01-01T12:00:01Z');
      const statuses = [
        { id: 3, createdAt: newerDate, state: PayoutRequestState.APPROVED },
        { id: 1, createdAt: baseDate, state: PayoutRequestState.CREATED },
        { id: 2, createdAt: baseDate, state: PayoutRequestState.DENIED },
      ] as PayoutRequestStatus[];
      const payoutRequest = {
        id: 1,
        createdAt: baseDate,
        updatedAt: newerDate,
        amount: ctx.dineroTransformer.from(100),
        requestedBy: ctx.users[0],
        approvedBy: undefined,
        payoutRequestStatus: statuses,
        pdf: undefined,
      } as unknown as PayoutRequest;

      // The row itself was not touched by the last status change.
      expect(PayoutRequestService.asBasePayoutRequestResponse({
        ...payoutRequest, updatedAt: baseDate,
      } as unknown as PayoutRequest).updatedAt).to.equal(newerDate.toISOString());

      expect(PayoutRequestService.asBasePayoutRequestResponse(payoutRequest).status)
        .to.equal(PayoutRequestState.APPROVED);
      expect(statuses.map((s) => s.id)).to.deep.equal([3, 1, 2]);

      const tiedStatuses = [
        { id: 10, createdAt: baseDate, state: PayoutRequestState.CANCELLED },
        { id: 5, createdAt: baseDate, state: PayoutRequestState.CREATED },
      ] as PayoutRequestStatus[];
      expect(PayoutRequestService.asBasePayoutRequestResponse({
        ...payoutRequest,
        payoutRequestStatus: tiedStatuses,
      } as unknown as PayoutRequest).status).to.equal(PayoutRequestState.CANCELLED);
    });

    /**
     * The given ids in the order of the list, read one request per page.
     */
    async function listIds(ids: number[], filters: PayoutRequestFilters = {}): Promise<number[]> {
      const listed: number[] = [];
      let total = Infinity;
      for (let skip = 0; skip < total; skip += 1) {
        const [page, count] = await new PayoutRequestService()
          .getPayoutRequests({ requestedById: ctx.users[2].id, ...filters }, { take: 1, skip });
        listed.push(...page.map((r) => r.id));
        total = count;
      }
      return listed.filter((id) => ids.includes(id));
    }

    /**
     * Create pending payout requests, the first one with the oldest status.
     */
    async function createPending(count: number): Promise<number[]> {
      const ids: number[] = [];
      for (let i = 0; i < count; i += 1) {
        const { id } = await new PayoutRequestSeeder().init(ctx.users[2], 100);
        await AppDataSource.query('UPDATE payout_request_status SET createdAt = ? WHERE payoutRequestId = ?',
          [toMySQLString(new Date(Date.now() - (count - i) * 60 * 60 * 1000)), id]);
        ids.push(id);
      }
      return ids;
    }

    [PayoutRequestState.APPROVED, PayoutRequestState.DENIED, PayoutRequestState.CANCELLED].forEach((state) => {
      it(`should list a request first after it is ${state}`, async () => {
        const ids = await createPending(3);
        const [oldest, middle, newest] = ids;
        expect(await listIds(ids)).to.deep.equal([newest, middle, oldest]);

        await new TransferService().createTransfer({
          amount: { amount: 100000, currency: 'EUR', precision: 2 },
          toId: ctx.users[2].id,
          fromId: undefined,
          description: 'Funding',
        });
        await new PayoutRequestService().updateStatus(oldest, state, ctx.users[1], await balanceOf(ctx.users[2].id));

        expect(await listIds(ids)).to.deep.equal([oldest, newest, middle]);
        const [unpaged] = await new PayoutRequestService().getPayoutRequests({ requestedById: ctx.users[2].id });
        const listed = unpaged.filter((r) => ids.includes(r.id));
        expect(listed.map((r) => r.id)).to.deep.equal([oldest, newest, middle]);

        // The response shows the time of the status change that the list is ordered on.
        const change = listed[0].payoutRequestStatus.find((s) => s.state === state);
        expect(PayoutRequestService.asBasePayoutRequestResponse(listed[0]).updatedAt)
          .to.equal(change.createdAt.toISOString());
        const pending = listed[1];
        expect(PayoutRequestService.asBasePayoutRequestResponse(pending).updatedAt)
          .to.equal(pending.payoutRequestStatus[0].createdAt.toISOString());
      });
    });

    it('should order requests with the same status time by id across pages', async () => {
      const ids = await createPending(4);
      await AppDataSource.query(
        `UPDATE payout_request_status SET createdAt = ? WHERE payoutRequestId IN (${ids.map(() => '?').join(', ')})`,
        [toMySQLString(new Date()), ...ids]);

      const expected = [...ids].reverse();
      expect(await listIds(ids)).to.deep.equal(expected);
      expect(await listIds(ids, { status: [PayoutRequestState.CREATED] })).to.deep.equal(expected);
    });
  });

  describe('getSinglePayoutRequest', () => {
    it('should return a single payout request', async () => {
      const { id } = ctx.payoutRequests[0];

      const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id);
      expect(payoutRequest).to.not.be.undefined;
      expect(payoutRequest.id).to.equal(id);
    });

    it('should return undefined if payout request does not exist', async () => {
      const { id } = ctx.payoutRequests[ctx.payoutRequests.length - 1];

      const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id + 1000);
      expect(payoutRequest).to.be.undefined;
    });
  });

  describe('createPayoutRequest', () => {
    it('should correctly create payout request for user', async () => {
      const lengthBefore = await PayoutRequest.count();
      const user = await memberWithBalance(500);
      const validRequest = getValidPayoutRequest(user.id);
      const payoutRequest = await new PayoutRequestService().createPayoutRequest(validRequest, user);

      expect(payoutRequest).to.not.be.undefined;
      expect(payoutRequest.amount.getAmount()).to.equal(500);
      expect(await PayoutRequest.count()).to.equal(lengthBefore + 1);
      expect(payoutRequest.bankAccountNumber).to
        .equal(validRequest.bankAccountNumber);
      expect(payoutRequest.bankAccountName).to
        .equal(validRequest.bankAccountName);
      expect(payoutRequest.payoutRequestStatus.length).to.equal(1);
      expect(payoutRequest.payoutRequestStatus[0].state).to.equal(PayoutRequestState.CREATED);
      expect(payoutRequest.payoutRequestStatus[0].changedBy.id).to.equal(user.id);
      expect(payoutRequest.requestedBy.id).to.equal(user.id);
      const entry = await AuditLogEntry.findOneByOrFail({
        action: AuditAction.PAYOUT_REQUEST_CREATE, entityId: String(payoutRequest.id),
      });
      expect(entry.changes).to.deep.equal({ forId: user.id, amount: euros(500), closeAccount: false });
    });

    it('should refuse a request without a balance above zero', async () => {
      for (const balance of [0, -1]) {
        const requester = await memberWithBalance(balance);
        await expect(new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester), `${balance}`)
          .to.eventually.be.rejectedWith(InsufficientBalanceError);
        expect(await PayoutRequest.countBy({ requestedBy: { id: requester.id } })).to.equal(0);
      }
    });

    it('should refuse a second open request, whoever creates either of them', async () => {
      const treasurer = ctx.users[1];
      for (const [first, second] of [['own', 'own'], ['own', 'other'], ['other', 'own']]) {
        const requester = await memberWithBalance(500);
        const actor = (who: string) => (who === 'own' ? requester : treasurer);
        const validRequest = getValidPayoutRequest(requester.id);
        const { id } = await new PayoutRequestService().createPayoutRequest(validRequest, actor(first));

        await expect(new PayoutRequestService().createPayoutRequest(validRequest, actor(second)), `${first}, ${second}`)
          .to.eventually.be.rejectedWith(OpenPayoutRequestError);
        const [requests] = await new PayoutRequestService().getPayoutRequests({ requestedById: requester.id });
        expect(requests.map((r) => r.id)).to.deep.equal([id]);
      }
    });

    [PayoutRequestState.APPROVED, PayoutRequestState.DENIED, PayoutRequestState.CANCELLED].forEach((state) => {
      it(`should allow a new request after the previous one is ${state}`, async () => {
        const { requester, id } = await memberWithRequest(1000);
        await new PayoutRequestService().updateStatus(id, state, ctx.users[1], euros(1000));
        // An approval leaves no balance to request.
        await generateBalance(500, requester.id);

        const next = await new PayoutRequestService()
          .createPayoutRequest(getValidPayoutRequest(requester.id), requester);
        expect(next.id).to.not.equal(id);
      });
    });

    it('should not refuse a request because someone else has an open one', async () => {
      const [requester, other] = [await memberWithBalance(500), await memberWithBalance(500)];
      await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(other.id), other);

      const created = await new PayoutRequestService()
        .createPayoutRequest(getValidPayoutRequest(requester.id), requester);
      expect(created.requestedBy.id).to.equal(requester.id);
    });

    it('should check the user type before the open request, and the open request before the balance', async () => {
      const { requester } = await memberWithRequest(500);
      const validRequest = getValidPayoutRequest(requester.id);

      await generateBalance(-500, requester.id);
      await expect(new PayoutRequestService().createPayoutRequest(validRequest, requester))
        .to.eventually.be.rejectedWith(OpenPayoutRequestError);
      await User.update(requester.id, { type: UserType.ORGAN });
      await expect(new PayoutRequestService().createPayoutRequest(validRequest, requester))
        .to.eventually.be.rejectedWith(InvalidInputError);
    });

    it('should save one of two concurrent requests', async () => {
      const requester = await memberWithBalance(500);
      const validRequest = getValidPayoutRequest(requester.id);

      const results = await Promise.allSettled([requester, ctx.users[1]].map((actor) => new PayoutRequestService()
        .createPayoutRequest(validRequest, actor)));

      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(rejected.length).to.equal(1);
      expect(rejected[0].reason).to.be.instanceOf(OpenPayoutRequestError);
      expect((await new PayoutRequestService().getPayoutRequests({ requestedById: requester.id }))[1]).to.equal(1);
    });
  });

  describe('the account of the requester', () => {
    const { APPROVED, DENIED, CANCELLED } = PayoutRequestState;

    const load = (id: number) => User.findOneByOrFail({ id });
    const isActive = async (id: number) => (await load(id)).active;
    /** Every recorded change of the user, oldest first. */
    const userChanges = async (id: number) => (await AuditLogEntry.find({
      where: { action: AuditAction.USER_UPDATE, entityType: AuditEntityType.USER, entityId: String(id) },
      order: { id: 'ASC' },
    })).map(({ actor, changes }) => ({ actorId: actor.id, changes }));

    it('should become inactive with the request, and only that', async () => {
      const requester = await memberWithBalance(500);
      const treasurer = ctx.users[1];
      const before = await load(requester.id);

      const { requestedBy } = await new PayoutRequestService()
        .createPayoutRequest(getValidPayoutRequest(requester.id), treasurer);

      expect(requestedBy.active).to.be.false;
      const { active, canGoIntoDebt, deleted } = await load(requester.id);
      expect({ active, canGoIntoDebt, deleted })
        .to.deep.equal({ active: false, canGoIntoDebt: before.canGoIntoDebt, deleted: false });
      expect(await userChanges(requester.id)).to.deep.equal([
        { actorId: treasurer.id, changes: { active: { before: true, after: false } } },
      ]);
    });

    [DENIED, CANCELLED].forEach((state) => {
      it(`should become active again when the request is ${state}`, async () => {
        const { requester, id } = await memberWithRequest(500);

        const updated = await new PayoutRequestService().updateStatus(id, state, ctx.users[1]);

        expect(updated.requestedBy.active).to.be.true;
        expect(await isActive(requester.id)).to.be.true;
        expect((await userChanges(requester.id))[1]).to.deep.equal(
          { actorId: ctx.users[1].id, changes: { active: { before: false, after: true } } },
        );
      });

      it(`should stay inactive when the request is ${state} but the account was inactive before it`, async () => {
        const requester = await memberWithBalance(500);
        await User.update(requester.id, { active: false });
        const { id } = await new PayoutRequestService()
          .createPayoutRequest(getValidPayoutRequest(requester.id), requester);

        await new PayoutRequestService().updateStatus(id, state, ctx.users[1]);

        expect(await isActive(requester.id)).to.be.false;
        expect(await userChanges(requester.id)).to.deep.equal([]);
      });
    });

    it('should stay inactive when the request is approved', async () => {
      const { requester, id } = await memberWithRequest(500);
      await new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(500));
      expect(await isActive(requester.id)).to.be.false;
      expect(await userChanges(requester.id)).to.have.lengthOf(1);
    });

    it('should stay inactive when the request of a deleted user is denied', async () => {
      const { requester, id } = await memberWithRequest(500);
      await User.update(requester.id, { deleted: true });
      await new PayoutRequestService().updateStatus(id, DENIED, ctx.users[1]);
      expect(await isActive(requester.id)).to.be.false;
    });

    it('should not change for a request from before a request made the account inactive', async () => {
      for (const active of [true, false]) {
        const { requester, id } = await memberWithRequest(500);
        await PayoutRequest.update(id, { requesterWasActive: false });
        await User.update(requester.id, { active });
        await new PayoutRequestService().updateStatus(id, CANCELLED, ctx.users[1]);
        expect(await isActive(requester.id)).to.equal(active);
      }
    });

    it('should roll back with a request that cannot be saved', async () => {
      const requester = await memberWithBalance(500);
      const log = sinon.stub(AuditService.prototype, 'log').callThrough();
      log.withArgs(sinon.match.any, sinon.match({ action: AuditAction.USER_UPDATE })).rejects(new Error('Audit failed'));
      try {
        await expect(new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester))
          .to.eventually.be.rejectedWith('Audit failed');
      } finally {
        log.restore();
      }
      expect(await isActive(requester.id)).to.be.true;
      expect(await PayoutRequest.countBy({ requestedBy: { id: requester.id } })).to.equal(0);
    });

    it('should stay inactive when a sync runs at the same time as the request', async () => {
      for (let round = 0; round < 5; round += 1) {
        const requester = await memberWithBalance(500);
        const firstName = `Round ${round}`;
        await Promise.all([
          new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester),
          new UserService().updateAndActivate(requester.id, { firstName }, SystemActor.GEWISDB_SYNC),
        ]);
        const stored = await load(requester.id);
        expect({ active: stored.active, firstName: stored.firstName }).to.deep.equal({ active: false, firstName });
      }
    });

    it('should stay inactive when a user from before the request changes type', async () => {
      const outdated = await load((await memberWithBalance(500)).id);
      expect(outdated.active).to.be.true;
      await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(outdated.id), outdated);

      await new UserService().updateUserType(outdated, UserType.LOCAL_USER, ctx.users[1]);

      const stored = await load(outdated.id);
      expect({ active: stored.active, type: stored.type }).to.deep.equal({ active: false, type: UserType.LOCAL_USER });
    });

    it('should stay inactive when it is deleted, and be restored when it is only deactivated', async () => {
      const deactivated = await memberWithRequest(500);
      await new UserService().closeUser(deactivated.requester.id, ctx.users[1]);
      expect((await new PayoutRequestService().getSinglePayoutRequest(deactivated.id)).payoutRequestStatus)
        .to.have.lengthOf(1);
      // A nightly job that closed the account runs again and closes it then.
      await new PayoutRequestService().updateStatus(deactivated.id, CANCELLED, deactivated.requester);
      expect(await isActive(deactivated.requester.id)).to.be.true;

      const { requester, id } = await memberWithRequest(500);
      await generateBalance(-500, requester.id);
      const closed = await new UserService().closeUser(requester.id, ctx.users[1], true);
      expect({ active: closed.active, deleted: closed.deleted }).to.deep.equal({ active: false, deleted: true });
      expect((await new PayoutRequestService().getSinglePayoutRequest(id)).payoutRequestStatus.map((s) => s.state))
        .to.have.members([PayoutRequestState.CREATED, CANCELLED]);
      expect(await userChanges(requester.id), 'never active in between').to.have.lengthOf(1);
    });
  });

  describe('a request that closes the account', () => {
    const { CREATED, APPROVED, DENIED, CANCELLED } = PayoutRequestState;

    const accept = async (userId: number) => new UserService().acceptToS(userId, {
      version: await TermsOfServiceService.getCurrentVersion(), extensiveDataProcessing: false,
    });

    const accountOf = async (id: number) => {
      const { active, deleted, canGoIntoDebt } = await User.findOneByOrFail({ id });
      return { active, deleted, canGoIntoDebt };
    };
    const open = { active: true, deleted: false, canGoIntoDebt: true };
    const waiting = { active: false, deleted: false, canGoIntoDebt: true };
    const closed = { active: false, deleted: true, canGoIntoDebt: false };

    it('should only be possible for the own account, before accepting the current terms', async () => {
      const decliner = await declinerWithBalance(1250);
      const accepted = await declinerWithBalance(1250);
      await acceptCurrentTos(accepted);
      const notRequired = await declinerWithBalance(1250, { tosRequired: false });

      for (const [requester, actor] of [[decliner, ctx.users[1]], [accepted, accepted], [notRequired, notRequired]]) {
        await expect(new PayoutRequestService().createPayoutRequest(closing(requester.id), actor))
          .to.eventually.be.rejectedWith(CloseAccountNotAllowedError);
        expect(await PayoutRequest.countBy({ requestedBy: { id: requester.id } })).to.equal(0);
        expect(await accountOf(requester.id)).to.deep.equal(open);
      }

      const { closeAccount } = await new PayoutRequestService().createPayoutRequest(closing(decliner.id), decliner);
      expect(closeAccount).to.be.true;
    });

    it('should be checked after the user type, and before the open request and the balance', async () => {
      const { requester } = await declinerWithRequest(500);
      await generateBalance(-500, requester.id);
      const create = () => new PayoutRequestService().createPayoutRequest(closing(requester.id), requester);

      await expect(create()).to.eventually.be.rejectedWith(OpenPayoutRequestError);
      await acceptCurrentTos(requester);
      await expect(create()).to.eventually.be.rejectedWith(CloseAccountNotAllowedError);
      await User.update(requester.id, { type: UserType.LOCAL_ADMIN });
      const error = await create().catch((e) => e);
      expect(error).to.be.instanceOf(InvalidInputError).and.not.instanceOf(CloseAccountNotAllowedError);
    });

    it('should pay out and close the account when it is approved, with one audit entry for each step', async () => {
      const { requester, id } = await declinerWithRequest(1250);
      await NfcAuthenticator.save({ userId: requester.id, nfcCode: `closing-${requester.id}` } as NfcAuthenticator);
      expect(await accountOf(requester.id)).to.deep.equal(waiting);

      const approved = await new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(1250));

      expect(approved.requestedBy.deleted).to.be.true;
      expect(await statesOf(id)).to.have.members([CREATED, APPROVED]);
      expect(await accountOf(requester.id)).to.deep.equal(closed);
      expect(await balanceOf(requester.id)).to.deep.equal(euros(0));
      expect(await NfcAuthenticator.countBy({ userId: requester.id })).to.equal(0);
      const transfers = await Transfer.find({ where: { fromId: requester.id }, relations: { payoutRequest: true } });
      expect(transfers.map((t) => [t.payoutRequest.id, t.amountInclVat.getAmount()])).to.deep.equal([[id, 1250]]);

      const entries = await AuditLogEntry.find({
        where: [
          { entityType: AuditEntityType.USER, entityId: String(requester.id) },
          { entityType: AuditEntityType.PAYOUT_REQUEST, entityId: String(id) },
        ],
        order: { id: 'ASC' },
      });
      expect(entries.map(({ action, actor, changes }) => ({ action, actorId: actor.id, changes }))).to.deep.equal([
        {
          action: AuditAction.PAYOUT_REQUEST_CREATE,
          actorId: requester.id,
          changes: { forId: requester.id, amount: euros(1250), closeAccount: true },
        },
        { action: AuditAction.USER_UPDATE, actorId: requester.id, changes: { active: { before: true, after: false } } },
        {
          action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS,
          actorId: ctx.users[1].id,
          changes: { state: { before: CREATED, after: APPROVED } },
        },
        { action: AuditAction.USER_DELETE, actorId: ctx.users[1].id, changes: { type: 'MEMBER' } },
      ]);

      const user = await User.findOneOrFail(UserService.getOptions({ id: requester.id, allowDeleted: true }));
      const { payoutRequests } = await new UserDataExportService().getUserDataExport(user, []);
      expect(payoutRequests.map((r) => ({ id: r.id, status: r.status, closeAccount: r.closeAccount, amount: r.amount })))
        .to.deep.equal([{ id, status: APPROVED, closeAccount: true, amount: euros(1250) }]);
    });

    it('should change nothing when the approval is refused', async () => {
      const { requester, id } = await declinerWithRequest(1250);
      const audit = await AuditLogEntry.count();
      const approve = (seen: number) => new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(seen));

      await expect(approve(1200)).to.eventually.be.rejectedWith(PayoutAmountChangedError);
      const log = sinon.stub(AuditService.prototype, 'log').callThrough();
      log.withArgs(sinon.match.any, sinon.match({ action: AuditAction.USER_DELETE })).rejects(new Error('Audit failed'));
      try {
        await expect(approve(1250)).to.eventually.be.rejectedWith('Audit failed');
      } finally {
        log.restore();
      }

      expect(await statesOf(id)).to.deep.equal([CREATED]);
      expect(await accountOf(requester.id)).to.deep.equal(waiting);
      expect(await balanceOf(requester.id)).to.deep.equal(euros(1250));
      expect(await AuditLogEntry.count()).to.equal(audit);
    });

    it('should leave the account open when a request without closeAccount is approved', async () => {
      const requester = await declinerWithBalance(500);
      const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester);
      await new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(500));
      expect(await accountOf(requester.id)).to.deep.equal(waiting);
    });

    [DENIED, CANCELLED].forEach((state) => {
      it(`should restore the account when it is ${state}, and then allow accepting the terms`, async () => {
        const { requester, id } = await declinerWithRequest(1250);
        await expect(accept(requester.id)).to.eventually.be.rejectedWith(OpenPayoutRequestError);
        expect(await new TermsOfServiceService().getAcceptances(requester.id)).to.be.empty;

        await new PayoutRequestService().updateStatus(id, state, state === DENIED ? ctx.users[1] : requester);

        expect(await accountOf(requester.id)).to.deep.equal(open);
        expect(await balanceOf(requester.id)).to.deep.equal(euros(1250));
        expect(await accept(requester.id)).to.equal(AcceptTosResult.SUCCESS);
      });
    });

    it('should not block accepting the terms without closeAccount', async () => {
      const requester = await declinerWithBalance(500);
      const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester);
      expect(await accept(requester.id)).to.equal(AcceptTosResult.SUCCESS);
      expect(await statesOf(id)).to.deep.equal([CREATED]);
    });

    it('should never exist together with accepted terms when both arrive at the same time', async () => {
      for (let round = 0; round < 5; round += 1) {
        const requester = await declinerWithBalance(500);
        const [created, accepted] = await Promise.allSettled([
          new PayoutRequestService().createPayoutRequest(closing(requester.id), requester),
          accept(requester.id),
        ]);
        expect([created.status, accepted.status]).to.have.members(['fulfilled', 'rejected']);
        const { reason } = [created, accepted].find((r): r is PromiseRejectedResult => r.status === 'rejected');
        expect(reason).to.be.instanceOf(created.status === 'rejected' ? CloseAccountNotAllowedError : OpenPayoutRequestError);
      }
    });

    it('should handle one of an approval, a second approval and a cancellation at the same time', async () => {
      for (let round = 0; round < 5; round += 1) {
        const { requester, id } = await declinerWithRequest(500);
        const results = await Promise.allSettled([
          new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(500)),
          new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(500)),
          new PayoutRequestService().updateStatus(id, CANCELLED, requester),
        ]);
        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        expect(rejected).to.have.lengthOf(2);
        rejected.forEach(({ reason }) => expect(reason).to.be.instanceOf(InvalidStateTransitionError));
        const states = await statesOf(id);
        expect(states).to.have.lengthOf(2);
        const isClosed = states.includes(APPROVED);
        expect(await accountOf(requester.id)).to.deep.equal(isClosed ? closed : open);
        expect(await balanceOf(requester.id)).to.deep.equal(euros(isClosed ? 0 : 500));
      }
    });
  });

  describe('open payments of the requester', () => {
    let stripe: StripeClientStubs;
    let count = 0;

    beforeEach(() => {
      stripe = stubStripeClient();
      stripe.paymentIntentsCancel.resolves({ status: 'canceled' });
    });

    afterEach(() => {
      stripe.factory.restore();
    });

    async function createIntent(): Promise<StripePaymentIntent> {
      count += 1;
      return StripePaymentIntent.save({
        stripeId: `pi_payout_${count}`, amount: DineroTransformer.Instance.from(2000),
      } as StripePaymentIntent);
    }

    async function startDeposit(to: User): Promise<StripePaymentIntent> {
      const stripePaymentIntent = await createIntent();
      await StripeDeposit.save({ stripePaymentIntent, to } as StripeDeposit);
      return stripePaymentIntent;
    }

    async function startPaymentLink(to: User): Promise<StripePaymentIntent> {
      const intent = await createIntent();
      const paymentRequest = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: to, createdBy: to, amount: DineroTransformer.Instance.from(2000), expiresAt: new Date(Date.now() + 86400000),
      }));
      await PaymentRequestAttempt.save({ paymentRequestUuid: paymentRequest.id, paymentIntentId: intent.id });
      return intent;
    }

    const create = (requester: User) => new PayoutRequestService()
      .createPayoutRequest(getValidPayoutRequest(requester.id), requester);

    async function expectNoRequest(requester: User) {
      expect(await PayoutRequest.countBy({ requestedBy: { id: requester.id } })).to.equal(0);
      expect((await User.findOneByOrFail({ id: requester.id })).active).to.be.true;
    }

    it('should be cancelled at Stripe when they are unpaid', async () => {
      const requester = await memberWithBalance(500);
      const intents = [await startDeposit(requester), await startPaymentLink(requester)];
      stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });

      const { amount } = await create(requester);

      expect(amount.getAmount()).to.equal(500);
      expect(stripe.paymentIntentsCancel.args.map(([id]) => id)).to.have.members(intents.map((i) => i.stripeId));
      expect((await User.findOneByOrFail({ id: requester.id })).active).to.be.false;
    });

    ['processing', 'succeeded'].forEach((status) => {
      it(`should refuse the request when one is ${status}, and leave the account active`, async () => {
        const requester = await memberWithBalance(500);
        await startDeposit(requester);
        const paid = await startPaymentLink(requester);
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
        stripe.paymentIntentsRetrieve.withArgs(paid.stripeId).resolves({ status });

        const error = await create(requester).catch((e) => e);

        expect(error).to.be.instanceOf(OpenDepositsError);
        expect(error.paymentIntentIds).to.deep.equal([paid.id]);
        expect(stripe.paymentIntentsCancel).to.not.have.been.called;
        await expectNoRequest(requester);
      });
    });

    it('should refuse the request when one starts between the Stripe call and the lock', async () => {
      const requester = await memberWithBalance(500);
      await startDeposit(requester);
      stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
      let later: StripePaymentIntent;
      stripe.paymentIntentsCancel.callsFake(async () => {
        later = await startDeposit(requester);
        return { status: 'canceled' };
      });

      const error = await create(requester).catch((e) => e);

      expect(error).to.be.instanceOf(OpenDepositsError);
      expect(error.paymentIntentIds).to.deep.equal([later.id]);
      await expectNoRequest(requester);
    });

    it('should check the request again after the Stripe call', async () => {
      const requester = await memberWithBalance(500);
      await startDeposit(requester);
      stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
      stripe.paymentIntentsCancel.callsFake(async () => {
        await generateBalance(-500, requester.id);
        return { status: 'canceled' };
      });

      await expect(create(requester)).to.eventually.be.rejectedWith(InsufficientBalanceError);
      await expectNoRequest(requester);
    });

    it('should be left alone when something else refuses the request', async () => {
      const withoutBalance = await memberWithBalance(0);
      const organ = await memberWithBalance(500);
      await User.update(organ.id, { type: UserType.ORGAN });
      const { requester: waiting } = await memberWithRequest(500);
      for (const [requester, error] of [
        [withoutBalance, InsufficientBalanceError], [organ, InvalidInputError], [waiting, OpenPayoutRequestError],
      ] as const) {
        await startDeposit(requester);
        await expect(create(requester)).to.eventually.be.rejectedWith(error);
      }
      expect(stripe.factory).to.not.have.been.called;
    });

    describe('when an approval closes the account', () => {
      const approve = (id: number, amount: number) => new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.APPROVED, ctx.users[1], euros(amount));

      async function expectStillWaiting({ requester, id }: { requester: User, id: number }, balance: number) {
        expect(await statesOf(id)).to.deep.equal([PayoutRequestState.CREATED]);
        expect((await User.findOneByOrFail({ id: requester.id })).deleted).to.be.false;
        expect(await balanceOf(requester.id)).to.deep.equal(euros(balance));
      }

      it('should be cancelled at Stripe when they are unpaid', async () => {
        const { requester, id } = await declinerWithRequest(500);
        const intents = [await startDeposit(requester), await startPaymentLink(requester)];
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });

        await approve(id, 500);

        expect(stripe.paymentIntentsCancel.args.map(([stripeId]) => stripeId)).to.have.members(intents.map((i) => i.stripeId));
        expect((await User.findOneByOrFail({ id: requester.id })).deleted).to.be.true;
      });

      it('should refuse the approval when one is processing', async () => {
        const waiting = await declinerWithRequest(500);
        await startDeposit(waiting.requester);
        stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });

        await expect(approve(waiting.id, 500)).to.eventually.be.rejectedWith(OpenDepositsError);

        expect(stripe.paymentIntentsCancel).to.not.have.been.called;
        await expectStillWaiting(waiting, 500);
      });

      it('should refuse the approval when one starts between the Stripe call and the lock', async () => {
        const waiting = await declinerWithRequest(500);
        await startDeposit(waiting.requester);
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
        stripe.paymentIntentsCancel.callsFake(async () => {
          await startDeposit(waiting.requester);
          return { status: 'canceled' };
        });

        await expect(approve(waiting.id, 500)).to.eventually.be.rejectedWith(OpenDepositsError);
        await expectStillWaiting(waiting, 500);
      });

      it('should check the amount again after the Stripe call', async () => {
        const waiting = await declinerWithRequest(500);
        await startDeposit(waiting.requester);
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
        stripe.paymentIntentsCancel.callsFake(async () => {
          await generateBalance(-100, waiting.requester.id);
          return { status: 'canceled' };
        });

        await expect(approve(waiting.id, 500)).to.eventually.be.rejectedWith(PayoutAmountChangedError);
        await expectStillWaiting(waiting, 400);
      });

      it('should be left alone when something else refuses the approval, or when nothing closes', async () => {
        const changed = await declinerWithRequest(500);
        await startDeposit(changed.requester);
        await expect(approve(changed.id, 400)).to.eventually.be.rejectedWith(PayoutAmountChangedError);
        await generateBalance(-500, changed.requester.id);
        await expect(approve(changed.id, 0)).to.eventually.be.rejectedWith(InsufficientBalanceError);
        await new PayoutRequestService().updateStatus(changed.id, PayoutRequestState.DENIED, ctx.users[1]);
        await expect(approve(changed.id, 0)).to.eventually.be.rejectedWith(InvalidStateTransitionError);

        const staysOpen = await memberWithRequest(500);
        await startDeposit(staysOpen.requester);
        await approve(staysOpen.id, 500);

        expect(stripe.factory).to.not.have.been.called;
      });
    });

    it('should not need Stripe when there are none', async () => {
      await create(await memberWithBalance(500));
      expect(stripe.factory).to.not.have.been.called;
    });
  });

  describe('canUpdateStatus', () => {
    const testShouldSucceed = async (id: number, state: PayoutRequestState) => {
      await expect(new PayoutRequestService().canUpdateStatus(id, state))
        .to.eventually.be.fulfilled;
    };

    const testShouldFail = async (
      id: number, state: PayoutRequestState, reason: PayoutRequestState,
    ) => {
      await expect(new PayoutRequestService().canUpdateStatus(id, state))
        .to.eventually.be.rejectedWith(`status ${reason} already exists.`);
    };

    it('should reject an unknown payout request', async () => {
      await expect(new PayoutRequestService().canUpdateStatus(999999, PayoutRequestState.APPROVED))
        .to.eventually.be.rejectedWith(NotFoundError);
    });

    it('should correctly allow CREATED status', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 0)[0];
      await testShouldSucceed(id, PayoutRequestState.CREATED);
    });

    it('should correctly allow APRROVED status', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[0];
      await testShouldSucceed(id, PayoutRequestState.APPROVED);
    });

    it('should correctly allow DENIED status', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[0];
      await testShouldSucceed(id, PayoutRequestState.DENIED);
    });

    it('should correctly allow CANCELLED status', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[0];
      await testShouldSucceed(id, PayoutRequestState.CANCELLED);
    });

    it('should not allow APPROVED status if DENIED exists', async () => {
      const failState = PayoutRequestState.DENIED;
      const { id } = ctx.payoutRequests
        .filter((req) => req.payoutRequestStatus.some((s) => s.state === failState))[0];
      await testShouldFail(id, PayoutRequestState.APPROVED, failState);
    });

    it('should not allow APPROVED status if CANCELLED exists', async () => {
      const failState = PayoutRequestState.CANCELLED;
      const { id } = ctx.payoutRequests
        .filter((req) => req.payoutRequestStatus.some((s) => s.state === failState))[0];
      await testShouldFail(id, PayoutRequestState.APPROVED, failState);
    });

    it('should not allow DENIED status if APPROVED exists', async () => {
      const failState = PayoutRequestState.APPROVED;
      const { id } = ctx.payoutRequests
        .filter((req) => req.payoutRequestStatus.some((s) => s.state === failState))[0];
      await testShouldFail(id, PayoutRequestState.DENIED, failState);
    });

    it('should not allow DENIED status if CANCELLED exists', async () => {
      const failState = PayoutRequestState.CANCELLED;
      const { id } = ctx.payoutRequests
        .filter((req) => req.payoutRequestStatus.some((s) => s.state === failState))[0];
      await testShouldFail(id, PayoutRequestState.DENIED, failState);
    });

    it('should not allow CANCELLED status if APPROVED exists', async () => {
      const failState = PayoutRequestState.APPROVED;
      const { id } = ctx.payoutRequests
        .filter((req) => req.payoutRequestStatus.some((s) => s.state === failState))[0];
      await testShouldFail(id, PayoutRequestState.CANCELLED, failState);
    });

    it('should not allow CANCELLED status if DENIED exists', async () => {
      const failState = PayoutRequestState.DENIED;
      const { id } = ctx.payoutRequests
        .filter((req) => req.payoutRequestStatus.some((s) => s.state === failState))[0];
      await testShouldFail(id, PayoutRequestState.CANCELLED, failState);
    });

    it('should not allow duplicate statusses', async () => {
      const states = Object.keys(PayoutRequestState);
      await Promise.all(states.map((state) => {
        const { id } = ctx.payoutRequests
          .filter((req) => req.payoutRequestStatus.some((s) => s.state === state))[0];
        return testShouldFail(
          id, state as PayoutRequestState, state as PayoutRequestState,
        );
      }));
    });
  });

  describe('updateStatus', () => {
    it('should correctly update status to CREATED', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 0)[3];
      const user = ctx.users[1];

      const payoutRequest = await new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.CREATED, user);
      expect(payoutRequest.payoutRequestStatus.length).to.equal(1);
      expect(payoutRequest.payoutRequestStatus[0].state).to.equal(PayoutRequestState.CREATED);
      expect(payoutRequest.approvedBy).to.be.null;
    });

    it('should correctly update status to CANCELLED', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[3];
      const user = ctx.users[1];

      const payoutRequest = await new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.CANCELLED, user);
      expect(payoutRequest.payoutRequestStatus.length).to.equal(2);
      expect(payoutRequest.payoutRequestStatus[1].state).to.equal(PayoutRequestState.CANCELLED);
      expect(payoutRequest.approvedBy).to.be.null;
    });

    it('should correctly update status to DENIED', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[4];
      const user = ctx.users[1];

      const payoutRequest = await new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.DENIED, user);
      expect(payoutRequest.payoutRequestStatus.length).to.equal(2);
      expect(payoutRequest.payoutRequestStatus[1].state).to.equal(PayoutRequestState.DENIED);
      expect(payoutRequest.approvedBy).to.be.null;
    });

    /**
     * Make sure that the requester has a balance above zero.
     * @returns the balance to approve
     */
    async function fund({ requestedBy }: PayoutRequest): Promise<DineroObject> {
      const { amount } = await balanceOf(requestedBy.id);
      if (amount <= 0) await generateBalance(3900 - amount, requestedBy.id);
      return balanceOf(requestedBy.id);
    }

    it('should correctly update status to APPROVED', async () => {
      const request = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[5];
      const { id } = request;
      const user = ctx.users[1];
      const amount = await fund(request);

      const payoutRequest = await new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.APPROVED, user, amount);
      expect(payoutRequest.payoutRequestStatus.length).to.equal(2);
      expect(payoutRequest.payoutRequestStatus[1].state).to.equal(PayoutRequestState.APPROVED);
      expect(payoutRequest.approvedBy).to.not.be.undefined;
      expect(payoutRequest.approvedBy.id).to.equal(user.id);

      const payoutRequestRaw = await PayoutRequest.findOne({
        where: { id: payoutRequest.id },
        relations: {
          transfer: true,
        },
      });
      expect(payoutRequestRaw.transfer).to.not.be.undefined;
    });

    it('should save no APPROVED status when the payout transfer cannot be created', async () => {
      const request = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[6];
      const { id } = request;
      const user = ctx.users[1];
      const amount = await fund(request);
      const stub = sinon.stub(TransferService.prototype, 'createTransfer').rejects(new Error('Transfer failed'));

      try {
        await expect(new PayoutRequestService().updateStatus(id, PayoutRequestState.APPROVED, user, amount))
          .to.eventually.be.rejectedWith('Transfer failed');
      } finally {
        stub.restore();
      }

      const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id);
      expect(payoutRequest.payoutRequestStatus.map((s) => s.state)).to.not.include(PayoutRequestState.APPROVED);
      expect(payoutRequest.approvedBy).to.be.null;
    });

    const payoutsOf = (userId: number) => Transfer.find({
      where: { fromId: userId }, relations: { payoutRequest: true },
    });

    /** Approving is refused with this error and writes nothing. */
    async function expectRefused(
      { requester, id }: { requester: User, id: number }, seenAmount: DineroObject | undefined, error: new (userId: number) => Error,
    ) {
      const snapshot = async () => ({
        statuses: (await PayoutRequestStatus.findBy({ payoutRequest: { id } })).map((s) => s.state),
        stored: (await PayoutRequest.findOneByOrFail({ id })).amount.getAmount(),
        balance: await balanceOf(requester.id),
        transfers: (await payoutsOf(requester.id)).map((t) => t.id),
        audit: await AuditLogEntry.count(),
      });
      const before = await snapshot();
      await expect(new PayoutRequestService().updateStatus(id, PayoutRequestState.APPROVED, ctx.users[1], seenAmount))
        .to.eventually.be.rejectedWith(error);
      expect(await snapshot()).to.deep.equal(before);
    }

    it('should pay out the balance at the moment of approval, once the approver saw it', async () => {
      const { requester, id } = await memberWithRequest(4250);
      await generateBalance(-1000, requester.id);

      const balances = sinon.spy(BalanceService.prototype, 'getBalances');
      const [[listed]] = await new PayoutRequestService().getPayoutRequests({
        requestedById: requester.id, status: [PayoutRequestState.CREATED],
      });
      expect(balances).to.have.been.calledOnce;
      balances.restore();
      expect(listed.amount.toObject()).to.deep.equal(euros(3250));
      expect((await new PayoutRequestService().getSinglePayoutRequest(id)).amount.toObject()).to.deep.equal(euros(3250));

      await expectRefused({ requester, id }, euros(4250), PayoutAmountChangedError);
      await expectRefused({ requester, id }, undefined, PayoutAmountChangedError);

      const approved = await new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.APPROVED, ctx.users[1], euros(3250));
      expect(approved.amount.toObject()).to.deep.equal(euros(3250));
      expect(await balanceOf(requester.id)).to.deep.equal(euros(0));
      const payouts = (await payoutsOf(requester.id)).filter((t) => t.payoutRequest != null);
      expect(payouts.map((t) => [t.payoutRequest.id, t.amountInclVat.getAmount()])).to.deep.equal([[id, 3250]]);
      const entry = await AuditLogEntry.findOneByOrFail({
        action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS, entityId: String(id),
      });
      expect(entry.changes).to.deep.equal({
        state: { before: PayoutRequestState.CREATED, after: PayoutRequestState.APPROVED },
        amount: { before: euros(4250), after: euros(3250) },
      });
    });

    it('should get the balances of a list with several requesters in one query', async () => {
      const first = await memberWithRequest(100);
      const second = await memberWithRequest(200);
      const denied = await memberWithRequest(300);
      await new PayoutRequestService().updateStatus(denied.id, PayoutRequestState.DENIED, ctx.users[1]);
      await generateBalance(5, denied.requester.id);

      const balances = sinon.spy(BalanceService.prototype, 'getBalances');
      const [requests] = await new PayoutRequestService().getPayoutRequests({
        requestedById: [first, second, denied].map(({ requester }) => requester.id),
      });
      expect(balances).to.have.been.calledOnce;
      balances.restore();
      expect(Object.fromEntries(requests.map((r) => [r.id, r.amount.getAmount()])))
        .to.deep.equal({ [first.id]: 100, [second.id]: 200, [denied.id]: 300 });
    });

    it('should not approve a balance of zero or less, but show and deny it', async () => {
      for (const balance of [0, -700]) {
        const waiting = await memberWithRequest(500);
        await generateBalance(balance - 500, waiting.requester.id);
        expect((await new PayoutRequestService().getSinglePayoutRequest(waiting.id)).amount.getAmount()).to.equal(balance);

        // The balance is checked before the amount, so a stale amount gives the same error.
        for (const seen of [balance, 500]) await expectRefused(waiting, euros(seen), InsufficientBalanceError);

        const denied = await new PayoutRequestService()
          .updateStatus(waiting.id, PayoutRequestState.DENIED, ctx.users[1]);
        expect(denied.amount.getAmount()).to.equal(balance);
      }
    });

    it('should check the state before the requester, and the requester before the balance and the amount', async () => {
      const { requester, id } = await memberWithRequest(500);
      await generateBalance(-600, requester.id);
      await User.update(requester.id, { deleted: true });
      const approve = () => new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.APPROVED, ctx.users[1], euros(1));

      await expect(approve()).to.eventually.be.rejectedWith(`User ${requester.id} is deleted.`);
      await new PayoutRequestService().updateStatus(id, PayoutRequestState.DENIED, ctx.users[1]);
      await expect(approve()).to.eventually.be.rejectedWith(InvalidStateTransitionError);
    });

    [PayoutRequestState.APPROVED, PayoutRequestState.DENIED, PayoutRequestState.CANCELLED].forEach((state) => {
      it(`should keep the amount of a request that is ${state} when the balance moves on`, async () => {
        const { requester, id } = await memberWithRequest(500);
        await generateBalance(250, requester.id);
        await new PayoutRequestService().updateStatus(id, state, ctx.users[1], euros(750));
        await generateBalance(1000, requester.id);

        expect((await new PayoutRequestService().getSinglePayoutRequest(id)).amount.getAmount()).to.equal(750);
        const [[listed]] = await new PayoutRequestService().getPayoutRequests({ requestedById: requester.id });
        expect(listed.amount.getAmount()).to.equal(750);
      });
    });

    it('should make one transfer for two concurrent approvals', async () => {
      const { requester, id } = await memberWithRequest(500);

      const results = await Promise.allSettled([1, 2].map(() => new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.APPROVED, ctx.users[1], euros(500))));

      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(rejected.length).to.equal(1);
      expect(rejected[0].reason).to.be.instanceOf(InvalidStateTransitionError);
      expect((await payoutsOf(requester.id)).length).to.equal(1);
      expect((await balanceOf(requester.id)).amount).to.equal(0);
    });

    it('should not approve but still deny a request of a deleted user with enough balance', async () => {
      const requester = await User.save({
        firstName: 'Deleted', lastName: 'Requester', type: UserType.MEMBER, active: false, deleted: true,
      } as User);
      const request = await new PayoutRequestSeeder().init(requester);
      const amount = await fund(request);
      const states = async () => (await new PayoutRequestService().getSinglePayoutRequest(request.id))
        .payoutRequestStatus.map((s) => s.state);

      await expect(new PayoutRequestService().updateStatus(request.id, PayoutRequestState.APPROVED, ctx.users[1], amount))
        .to.eventually.be.rejectedWith(ConflictError);
      expect(await states()).to.deep.equal([PayoutRequestState.CREATED]);
      expect(await balanceOf(requester.id)).to.deep.equal(amount);

      await new PayoutRequestService().updateStatus(request.id, PayoutRequestState.DENIED, ctx.users[1]);
      expect(await states()).to.have.members([PayoutRequestState.CREATED, PayoutRequestState.DENIED]);
    });

    it('should record the status change in the audit log', async () => {
      const { id } = await memberWithRequest(500);
      await new PayoutRequestService().updateStatus(id, PayoutRequestState.DENIED, ctx.users[1]);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS, entityId: String(id) },
      });
      expect(entry.actor.id).to.equal(ctx.users[1].id);
      expect(entry.changes).to.deep.equal({
        state: { before: PayoutRequestState.CREATED, after: PayoutRequestState.DENIED },
      });
    });

    it('should throw error if cannot update to status', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[5];
      const user = ctx.users[1];

      await expect(new PayoutRequestService().updateStatus(id, PayoutRequestState.CREATED, user))
        .to.eventually.be.rejectedWith(`status ${PayoutRequestState.CREATED} already exists`);
    });

    it('should throw error if payout request does not exist', async () => {
      let { id } = ctx.payoutRequests[ctx.payoutRequests.length - 1];
      id += 3900;
      const user = ctx.users[1];

      await expect(new PayoutRequestService().updateStatus(id, PayoutRequestState.CREATED, user))
        .to.eventually.be.rejectedWith(`PayoutRequest with ID ${id} does not exist`);
    });

    describe('emails', () => {
      const { APPROVED, DENIED, CANCELLED, CREATED } = PayoutRequestState;
      let send: sinon.SinonStub;
      let notify: sinon.SinonSpy;
      let originalFR: string | undefined;

      beforeEach(async () => {
        await Task.clear();
        originalFR = process.env.FINANCIAL_RESPONSIBLE;
        process.env.FINANCIAL_RESPONSIBLE = 'treasurer@example.test';
        send = sinon.stub().resolves();
        sinon.stub(Mailer, 'getInstance').returns({ send } as unknown as Mailer);
        notify = sinon.spy(Notifier.prototype, 'notify');
      });

      afterEach(() => {
        sinon.restore();
        if (originalFR === undefined) delete process.env.FINANCIAL_RESPONSIBLE;
        else process.env.FINANCIAL_RESPONSIBLE = originalFR;
      });

      /**
       * A waiting request of EUR 12.34 by a new member with exactly that balance.
       */
      async function createRequest(member: Partial<User> = {}): Promise<PayoutRequest> {
        const requester = await User.save({
          firstName: 'Payout', lastName: 'Mail', type: UserType.MEMBER, active: true, email: 'payout@example.test', ...member,
        } as User);
        await generateBalance(1234, requester.id);
        return new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(requester.id), requester);
      }

      const stateOf = async (id: number) => PayoutRequestService.asBasePayoutRequestResponse(
        await new PayoutRequestService().getSinglePayoutRequest(id)).status;

      /**
       * Wait for every notification that was started, and render the emails they sent.
       */
      async function sentEmails() {
        await Promise.all(notify.returnValues);
        const runner = new TaskRunner();
        for (let i = 0; i < notify.callCount; i++) await runner.runOne();
        return send.args.map(([to, message, language]: [User, MailMessage<unknown>, Language]) => ({
          userId: to.id, ...message.getOptions(to, language),
        }));
      }

      [
        { state: APPROVED, language: Language.ENGLISH, subject: 'Your payout request was approved', parts: () => [ctx.dineroTransformer.from(1234).toFormat(), 'was taken off your SudoSOS balance', 'The Treasurer of the BAr Committee transfers this amount to your bank account by hand, so it can take a few days'] },
        { state: APPROVED, language: Language.DUTCH, subject: 'Je uitbetalingsverzoek is goedgekeurd', parts: () => [ctx.dineroTransformer.from(1234).toFormat(), 'van je SudoSOS-saldo afgeschreven', 'De penningmeester van de BAr Commissie maakt dit bedrag handmatig over naar je bankrekening', 'een paar dagen duren'] },
        { state: DENIED, language: Language.ENGLISH, subject: 'Your payout request was denied', parts: () => ['Your SudoSOS balance has not changed', 'treasurer@example.test'] },
        { state: DENIED, language: Language.DUTCH, subject: 'Je uitbetalingsverzoek is afgewezen', parts: () => ['Je SudoSOS-saldo is niet veranderd', 'treasurer@example.test'] },
      ].forEach(({ state, language, subject, parts }) => {
        it(`should send the requester one ${language} email when the request is ${state}`, async () => {
          const request = await createRequest();
          await new UserSettingsStore().setSetting(request.requestedBy.id, 'language', language);

          await new PayoutRequestService().updateStatus(request.id, state, ctx.users[1], euros(1234));

          const emails = await sentEmails();
          expect(emails).to.have.length(1);
          expect(emails[0]).to.include({ userId: request.requestedBy.id, to: 'payout@example.test', subject });
          for (const part of parts()) {
            expect(emails[0].text).to.include(part);
            expect(emails[0].html).to.include(part);
          }
          expect(emails[0].text).to.not.include(request.bankAccountNumber);
          expect(emails[0].html).to.not.include(request.bankAccountNumber);
        });
      });

      [
        { language: Language.ENGLISH, accountClosed: 'Your SudoSOS account is now closed, as you asked. You can no longer sign in.' },
        { language: Language.DUTCH, accountClosed: 'Je SudoSOS-account is nu gesloten, zoals je had gevraagd. Je kunt niet meer inloggen.' },
      ].forEach(({ language, accountClosed }) => {
        it(`should say in the ${language} approval email that the account is closed, only when it is`, async () => {
          const closes = await declinerWithRequest(1234, { email: 'closed@example.test' });
          const staysOpen = await createRequest();
          for (const { id, userId } of [
            { id: closes.id, userId: closes.requester.id }, { id: staysOpen.id, userId: staysOpen.requestedBy.id },
          ]) {
            await new UserSettingsStore().setSetting(userId, 'language', language);
            await new PayoutRequestService().updateStatus(id, APPROVED, ctx.users[1], euros(1234));
          }

          const emails = await sentEmails();
          expect(emails).to.have.length(2);
          const closedEmail = emails.find(({ to }) => to === 'closed@example.test');
          const openEmail = emails.find(({ to }) => to === 'payout@example.test');
          const amount = ctx.dineroTransformer.from(1234).toFormat();
          for (const format of ['text', 'html'] as const) {
            expect(closedEmail[format]).to.include(amount).and.include(accountClosed);
            expect(openEmail[format]).to.include(amount).and.not.include(accountClosed);
          }
        });
      });

      [APPROVED, DENIED].forEach((state) => {
        it(`should email an inactive requester when the request is ${state}`, async () => {
          const request = await createRequest({ active: false });
          await new PayoutRequestService().updateStatus(request.id, state, ctx.users[1], euros(1234));
          expect((await sentEmails()).map((mail) => mail.userId)).to.deep.equal([request.requestedBy.id]);
        });

        it(`should send nothing when the transaction that sets ${state} rolls back`, async () => {
          const request = await createRequest();
          await expect(ctx.connection.transaction(async (manager) => {
            await new PayoutRequestService(manager).updateStatus(request.id, state, ctx.users[1], euros(1234));
            throw new Error('Rolled back');
          })).to.eventually.be.rejectedWith('Rolled back');

          expect(await stateOf(request.id)).to.equal(CREATED);
          expect(notify).to.not.have.been.called;
        });
      });

      it('should send nothing when a request is created or cancelled', async () => {
        const { id, requestedBy } = await createRequest();
        await new PayoutRequestService().updateStatus(id, CANCELLED, requestedBy);
        expect(await stateOf(id)).to.equal(CANCELLED);
        expect(notify).to.not.have.been.called;
      });

      it('should approve without an email when the requester has no email address', async () => {
        const request = await createRequest({ email: '' });
        await new PayoutRequestService().updateStatus(request.id, APPROVED, ctx.users[1], euros(1234));
        expect(await stateOf(request.id)).to.equal(APPROVED);
        expect(notify).to.not.have.been.called;
      });

      it('should keep the request approved when the email fails', async () => {
        send.rejects(new Error('SMTP is down'));
        const request = await createRequest();

        const updated = await new PayoutRequestService().updateStatus(request.id, APPROVED, ctx.users[1], euros(1234));

        await sentEmails();
        expect(send).to.have.been.calledOnce;
        expect(updated.approvedBy.id).to.equal(ctx.users[1].id);
        expect(await stateOf(request.id)).to.equal(APPROVED);
        expect((await new BalanceService().getBalance(request.requestedBy.id)).amount.amount).to.equal(0);
      });
    });
  });
});
