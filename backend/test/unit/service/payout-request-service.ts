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
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import BalanceService from '../../../src/service/balance-service';
import TransferService from '../../../src/service/transfer-service';
import { PayoutRequestSeeder, UserSeeder } from '../../seed';
import {
  ConflictError, InsufficientBalanceError, InvalidInputError, InvalidStateTransitionError, NotFoundError,
  OpenPayoutRequestError,
} from '../../../src/errors';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import AuditLogEntry, { AuditAction } from '../../../src/entity/audit/audit-log-entry';
import { toMySQLString } from '../../../src/helpers/timestamps';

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

  async function getValidPayoutRequest(id: number): Promise<PayoutRequestRequest> {
    const balance = await new BalanceService().getBalance(id);
    return {
      amount: {
        amount: balance.amount.amount,
        precision: balance.amount.precision,
        currency: balance.amount.currency,
      },
      bankAccountNumber: 'NL22 ABNA 0528195913',
      bankAccountName: 'Studievereniging GEWIS',
      forId: id,
    };
  }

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
        .createPayoutRequest(await getValidPayoutRequest(requester.id), requester);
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
        await new PayoutRequestService().updateStatus(oldest, state, ctx.users[1]);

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
      const validRequest = await getValidPayoutRequest(user.id);
      const payoutRequest = await new PayoutRequestService().createPayoutRequest(validRequest, user);

      expect(payoutRequest).to.not.be.undefined;
      expect(await PayoutRequest.count()).to.equal(lengthBefore + 1);
      expect(payoutRequest.bankAccountNumber).to
        .equal(validRequest.bankAccountNumber);
      expect(payoutRequest.bankAccountName).to
        .equal(validRequest.bankAccountName);
      expect(payoutRequest.payoutRequestStatus.length).to.equal(1);
      expect(payoutRequest.payoutRequestStatus[0].state).to.equal(PayoutRequestState.CREATED);
      expect(payoutRequest.payoutRequestStatus[0].changedBy.id).to.equal(user.id);
      expect(payoutRequest.requestedBy.id).to.equal(user.id);
    });

    it('should refuse a second open request, whoever creates either of them', async () => {
      const treasurer = ctx.users[1];
      for (const [first, second] of [['own', 'own'], ['own', 'other'], ['other', 'own']]) {
        const requester = await memberWithBalance(500);
        const actor = (who: string) => (who === 'own' ? requester : treasurer);
        const validRequest = await getValidPayoutRequest(requester.id);
        const { id } = await new PayoutRequestService().createPayoutRequest(validRequest, actor(first));

        await expect(new PayoutRequestService().createPayoutRequest(validRequest, actor(second)), `${first}, ${second}`)
          .to.eventually.be.rejectedWith(OpenPayoutRequestError);
        const [requests] = await new PayoutRequestService().getPayoutRequests({ requestedById: requester.id });
        expect(requests.map((r) => r.id)).to.deep.equal([id]);
      }
    });

    [PayoutRequestState.APPROVED, PayoutRequestState.DENIED, PayoutRequestState.CANCELLED].forEach((state) => {
      it(`should allow a new request after the previous one is ${state}`, async () => {
        const requester = await memberWithBalance(1000);
        const validRequest = await getValidPayoutRequest(requester.id);
        validRequest.amount.amount = 500;
        const { id } = await new PayoutRequestService().createPayoutRequest(validRequest, requester);
        await new PayoutRequestService().updateStatus(id, state, ctx.users[1]);

        const next = await new PayoutRequestService().createPayoutRequest(validRequest, requester);
        expect(next.id).to.not.equal(id);
      });
    });

    it('should not refuse a request because someone else has an open one', async () => {
      const [requester, other] = [await memberWithBalance(500), await memberWithBalance(500)];
      await new PayoutRequestService().createPayoutRequest(await getValidPayoutRequest(other.id), other);

      const created = await new PayoutRequestService()
        .createPayoutRequest(await getValidPayoutRequest(requester.id), requester);
      expect(created.requestedBy.id).to.equal(requester.id);
    });

    it('should check the user type before the open request, and the open request before the balance', async () => {
      const requester = await memberWithBalance(500);
      const validRequest = await getValidPayoutRequest(requester.id);
      await new PayoutRequestService().createPayoutRequest(validRequest, requester);

      validRequest.amount.amount = 501;
      await expect(new PayoutRequestService().createPayoutRequest(validRequest, requester))
        .to.eventually.be.rejectedWith(OpenPayoutRequestError);
      await User.update(requester.id, { type: UserType.ORGAN });
      await expect(new PayoutRequestService().createPayoutRequest(validRequest, requester))
        .to.eventually.be.rejectedWith(InvalidInputError);
    });

    it('should save one of two concurrent requests', async () => {
      const requester = await memberWithBalance(500);
      const validRequest = await getValidPayoutRequest(requester.id);

      const results = await Promise.allSettled([requester, ctx.users[1]].map((actor) => new PayoutRequestService()
        .createPayoutRequest(validRequest, actor)));

      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(rejected.length).to.equal(1);
      expect(rejected[0].reason).to.be.instanceOf(OpenPayoutRequestError);
      expect((await new PayoutRequestService().getPayoutRequests({ requestedById: requester.id }))[1]).to.equal(1);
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
     * Give the requester of the payout request enough balance to approve it.
     */
    async function fund(request: PayoutRequest): Promise<void> {
      const balance = await new BalanceService().getBalance(request.requestedBy.id);
      const shortage = request.amount.getAmount() - balance.amount.amount;
      if (shortage <= 0) return;
      await new TransferService().createTransfer({
        amount: { amount: shortage, currency: 'EUR', precision: 2 },
        toId: request.requestedBy.id,
        fromId: undefined,
        description: 'Funding',
      });
    }

    it('should correctly update status to APPROVED', async () => {
      const request = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[5];
      const { id } = request;
      const user = ctx.users[1];
      await fund(request);

      const payoutRequest = await new PayoutRequestService()
        .updateStatus(id, PayoutRequestState.APPROVED, user);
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
      await fund(request);
      const stub = sinon.stub(TransferService.prototype, 'createTransfer').rejects(new Error('Transfer failed'));

      try {
        await expect(new PayoutRequestService().updateStatus(id, PayoutRequestState.APPROVED, user))
          .to.eventually.be.rejectedWith('Transfer failed');
      } finally {
        stub.restore();
      }

      const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id);
      expect(payoutRequest.payoutRequestStatus.map((s) => s.state)).to.not.include(PayoutRequestState.APPROVED);
      expect(payoutRequest.approvedBy).to.be.null;
    });

    it('should not approve more than the requester\'s balance', async () => {
      const request = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[7];
      const balance = await new BalanceService().getBalance(request.requestedBy.id);
      expect(balance.amount.amount).to.be.lessThan(request.amount.getAmount());

      await expect(new PayoutRequestService().updateStatus(request.id, PayoutRequestState.APPROVED, ctx.users[1]))
        .to.eventually.be.rejectedWith(InsufficientBalanceError);
      const after = await new PayoutRequestService().getSinglePayoutRequest(request.id);
      expect(after.payoutRequestStatus.map((s) => s.state)).to.not.include(PayoutRequestState.APPROVED);
    });

    it('should reject the losing one of two concurrent full-balance approvals as an invalid transition', async () => {
      const builder = await (await UserFactory()).addBalance(500);
      await inUserContext([await builder.get()], async (requester: User) => {
        const { id } = await new PayoutRequestService()
          .createPayoutRequest(await getValidPayoutRequest(requester.id), requester);

        const results = await Promise.allSettled([1, 2].map(() => new PayoutRequestService()
          .updateStatus(id, PayoutRequestState.APPROVED, ctx.users[1])));

        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        expect(rejected.length).to.equal(1);
        expect(rejected[0].reason).to.be.instanceOf(InvalidStateTransitionError);
        const balance = await new BalanceService().getBalance(requester.id);
        expect(balance.amount.amount).to.equal(0);
      });
    });

    it('should not approve but still deny a request of a deleted user with enough balance', async () => {
      const requester = await User.save({
        firstName: 'Deleted', lastName: 'Requester', type: UserType.MEMBER, active: false, deleted: true,
      } as User);
      const request = await new PayoutRequestSeeder().init(requester);
      await fund(request);
      const states = async () => (await new PayoutRequestService().getSinglePayoutRequest(request.id))
        .payoutRequestStatus.map((s) => s.state);

      await expect(new PayoutRequestService().updateStatus(request.id, PayoutRequestState.APPROVED, ctx.users[1]))
        .to.eventually.be.rejectedWith(ConflictError);
      expect(await states()).to.deep.equal([PayoutRequestState.CREATED]);
      expect((await new BalanceService().getBalance(requester.id)).amount.amount).to.equal(request.amount.getAmount());

      await new PayoutRequestService().updateStatus(request.id, PayoutRequestState.DENIED, ctx.users[1]);
      expect(await states()).to.have.members([PayoutRequestState.CREATED, PayoutRequestState.DENIED]);
    });

    it('should record the status change in the audit log', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.payoutRequestStatus.length === 1)[8];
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
  });
});
