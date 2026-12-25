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
import dinero from 'dinero.js';

import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import PaymentRequestService, { CreatePaymentRequestParams } from '../../../src/service/payment-request-service';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import Transfer from '../../../src/entity/transactions/transfer';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import { PaymentRequestSeeder, PayoutRequestSeeder } from '../../seed';
import StripeWebhookService from '../../../src/service/stripe-webhook-service';
import { DEPOSIT_RESERVATION_WINDOW_MS } from '../../../src/service/stripe-service';
import PaymentStartService from '../../../src/service/payment-start-service';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import {
  ConflictError,
  IllegalPaymentRequestTransitionError,
  InvalidPaymentRequestBeneficiaryError,
  InvalidPaymentRequestError,
  UserInactiveError,
} from '../../../src/errors';
import { getConfiguredLogger } from '../../../src/helpers/logging';
import { toMySQLString } from '../../../src/helpers/timestamps';
import { StripeClientStubs, stubStripeClient } from '../../helpers/stripe-helpers';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';

describe('PaymentRequestService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    admin: User,
    member: User,
    inactive: User,
    invoiceUser: User,
    posUser: User,
    deleted: User,
    service: PaymentRequestService,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const admin = await User.save({
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
    });
    const member = await User.save({
      firstName: 'Member',
      type: UserType.MEMBER,
      active: true,
    });
    const inactive = await User.save({
      firstName: 'Inactive',
      type: UserType.MEMBER,
      active: false,
    });
    const invoiceUser = await User.save({
      firstName: 'Invoice',
      type: UserType.INVOICE,
      active: true,
    });
    const posUser = await User.save({
      firstName: 'POS',
      type: UserType.POINT_OF_SALE,
      active: true,
    });
    const deleted = await User.save({
      firstName: 'Deleted',
      type: UserType.MEMBER,
      active: false,
      deleted: true,
    });

    ctx = {
      connection,
      admin,
      member,
      inactive,
      invoiceUser,
      posUser,
      deleted,
      service: new PaymentRequestService(),
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('User.publicName', () => {
    const cases: Array<{
      firstName: string, lastName: string, nickname?: string, expected: string
    }> = [
      { firstName: 'John', lastName: 'Doe', nickname: 'Johnny', expected: 'John D.' },
      { firstName: 'John', lastName: '', expected: 'John' },
      { firstName: 'John', lastName: '   ', expected: 'John' },
      { firstName: 'Noel', lastName: 'van de Vrie', expected: 'Noel V.' },
      { firstName: 'Jan', lastName: "'t Hart", expected: 'Jan H.' },
      { firstName: 'Ali', lastName: 'O\u0308zturk', expected: 'Ali \u00d6.' },
      { firstName: 'John', lastName: 'van der', expected: 'John V.' },
      { firstName: '  John  ', lastName: 'Doe', expected: 'John D.' },
      { firstName: '', lastName: 'Doe', expected: 'D.' },
      { firstName: '   ', lastName: 'Doe', expected: 'D.' },
      { firstName: 'John', lastName: '---', expected: 'John' },
    ];
    cases.forEach(({ firstName, lastName, nickname, expected }) => {
      it(`formats "${firstName} ${lastName}" as "${expected}"`, () => {
        const user = { firstName, lastName, nickname } as User;
        expect(User.publicName(user)).to.equal(expected);
      });
    });
  });

  describe('validatePayable', () => {
    it('accepts MEMBER users', () => {
      expect(() => PaymentRequestService.validatePayable(ctx.member)).to.not.throw();
    });
    it('accepts inactive users (alumni with debt is the whole point)', () => {
      expect(() => PaymentRequestService.validatePayable(ctx.inactive)).to.not.throw();
    });
    it('accepts INVOICE users', () => {
      expect(() => PaymentRequestService.validatePayable(ctx.invoiceUser)).to.not.throw();
    });
    it('rejects POINT_OF_SALE users', () => {
      expect(() => PaymentRequestService.validatePayable(ctx.posUser))
        .to.throw(InvalidPaymentRequestBeneficiaryError);
    });
    it('rejects soft-deleted users', () => {
      expect(() => PaymentRequestService.validatePayable(ctx.deleted))
        .to.throw(InvalidPaymentRequestBeneficiaryError);
    });
    it('rejects missing user', () => {
      expect(() => PaymentRequestService.validatePayable(null as unknown as User))
        .to.throw(InvalidPaymentRequestBeneficiaryError);
    });
  });

  describe('createPaymentRequest', () => {
    const futureDate = (): Date => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const pastDate = (): Date => new Date(Date.now() - 1000);

    const expectCreateError = async (
      params: CreatePaymentRequestParams,
      code: InvalidPaymentRequestError['code'],
    ): Promise<void> => {
      const before = await PaymentRequest.count();
      const error = await ctx.service.createPaymentRequest(params)
        .then((): unknown => undefined, (e: unknown) => e);
      expect(error).to.be.instanceOf(InvalidPaymentRequestError);
      expect((error as InvalidPaymentRequestError).code).to.equal(code);
      expect(await PaymentRequest.count()).to.equal(before);
    };

    it('persists a new PENDING request with immutable amount', async () => {
      const amount = DineroTransformer.Instance.from(1234);
      const created = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount,
        expiresAt: futureDate(),
        description: 'Unit-test create',
      });
      expect(created.id).to.be.a('string').with.lengthOf(36);
      expect(created.amount.getAmount()).to.equal(1234);
      expect(created.status).to.equal(PaymentRequestStatus.PENDING);
      expect(created.paidAt).to.equal(null);
      expect(created.cancelledAt).to.equal(null);
      expect(created.description).to.equal('Unit-test create');

      const reloaded = await ctx.service.getPaymentRequest(created.id);
      expect(reloaded).to.not.equal(null);
      expect(reloaded!.id).to.equal(created.id);
    });

    it('rejects past expiresAt', async () => {
      await expectCreateError({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(100),
        expiresAt: pastDate(),
      }, 'INVALID_EXPIRES_AT');
    });

    it('rejects an amount below the minimum or a negative amount', async () => {
      const amounts = [
        DineroTransformer.Instance.from(49),
        DineroTransformer.Instance.from(0),
        DineroTransformer.Instance.from(-100),
      ];
      for (const amount of amounts) {
        await expectCreateError({
          for: ctx.member,
          createdBy: ctx.admin,
          amount,
          expiresAt: futureDate(),
        }, 'INVALID_AMOUNT');
      }
    });

    it('accepts the minimum amount of 50 cents', async () => {
      const created = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(50),
        expiresAt: futureDate(),
      });
      expect(created.amount.getAmount()).to.equal(50);
      expect(created.status).to.equal(PaymentRequestStatus.PENDING);
    });

    it('rejects a non-default precision or currency', async () => {
      const amounts = [
        dinero({ amount: 500, precision: 3, currency: 'EUR' }),
        dinero({ amount: 500, precision: 2, currency: 'USD' }),
      ];
      for (const amount of amounts) {
        await expectCreateError({
          for: ctx.member,
          createdBy: ctx.admin,
          amount,
          expiresAt: futureDate(),
        }, 'INVALID_AMOUNT');
      }
    });

    it('rejects ineligible beneficiary (POS)', async () => {
      await expect(ctx.service.createPaymentRequest({
        for: ctx.posUser,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: futureDate(),
      })).to.be.rejectedWith(InvalidPaymentRequestBeneficiaryError);
    });

    it('rejects a description longer than the column limit', async () => {
      await expectCreateError({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: futureDate(),
        description: 'x'.repeat(256),
      }, 'DESCRIPTION_TOO_LONG');
    });

    it('rejects soft-deleted beneficiary', async () => {
      await expect(ctx.service.createPaymentRequest({
        for: ctx.deleted,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: futureDate(),
      })).to.be.rejectedWith(InvalidPaymentRequestBeneficiaryError);
    });
  });

  describe('createPaymentRequest for inactive accounts and waiting payout requests', () => {
    const saveUser = (active: boolean, balance: number) => User.save({
      firstName: 'Alumnus', type: UserType.MEMBER, active,
    } as User).then(async (user) => {
      const amountInclVat = DineroTransformer.Instance.from(Math.abs(balance));
      if (balance < 0) await Transfer.save({ fromId: user.id, amountInclVat });
      if (balance > 0) await Transfer.save({ toId: user.id, amountInclVat });
      return user;
    });
    const create = (user: User, amount: number) => ctx.service.createPaymentRequest({
      for: user,
      createdBy: ctx.admin,
      amount: DineroTransformer.Instance.from(amount),
      expiresAt: new Date(Date.now() + 86400000),
    });

    it('accepts only the exact debt of an inactive account', async () => {
      const user = await saveUser(false, -833);

      await expect(create(user, 832)).to.be.rejectedWith(UserInactiveError);
      await expect(create(user, 834)).to.be.rejectedWith(UserInactiveError);
      expect(await PaymentRequest.countBy({ for: { id: user.id } })).to.equal(0);
      expect((await create(user, 833)).status).to.equal(PaymentRequestStatus.PENDING);
    });

    it.each([0, 833])('refuses an inactive account with a balance of %i cents', async (balance) => {
      const user = await saveUser(false, balance);
      await expect(create(user, 833)).to.be.rejectedWith(UserInactiveError);
    });

    it('reads whether the account is active again instead of trusting the given user', async () => {
      const user = await saveUser(true, 0);
      await User.update(user.id, { active: false });
      expect(user.active).to.be.true;
      await expect(create(user, 833)).to.be.rejectedWith(UserInactiveError);
    });

    it('re-validates the beneficiary under the lock when the account was deleted concurrently', async () => {
      const user = await saveUser(false, -833);
      await User.update(user.id, { deleted: true });
      expect(user.deleted).to.be.false;
      await expect(create(user, 833)).to.be.rejectedWith(InvalidPaymentRequestBeneficiaryError);
    });

    it('does not treat an old unsettled succeeded deposit as abandoned', async () => {
      const user = await saveUser(false, -833);
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_settled_old_${user.id}`,
        amount: DineroTransformer.Instance.from(833),
        createdAt: new Date(Date.now() - DEPOSIT_RESERVATION_WINDOW_MS - 60_000),
      } as StripePaymentIntent);
      await StripePaymentIntentStatus.save({
        stripePaymentIntent: intent,
        state: StripePaymentIntentState.SUCCEEDED,
      } as StripePaymentIntentStatus);
      await StripeDeposit.save({
        to: user,
        stripePaymentIntent: intent,
        transfer: null,
      } as StripeDeposit);

      await expect(create(user, 833)).to.be.rejectedWith(UserInactiveError);
    });

    it.each([true, false])('refuses the exact debt of a deleted account in assertMayStart, with active %s', async (active) => {
      const user = await saveUser(active, -833);
      await User.update(user.id, { deleted: true });

      await expect(new PaymentStartService().assertMayStart(
        user.id, DineroTransformer.Instance.from(833),
      )).to.be.rejectedWith(UserInactiveError);
    });

    it('refuses an inactive account while the payment of another link is open', async () => {
      const user = await saveUser(false, -833);
      const first = await create(user, 833);
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_first_${first.id}`, amount: first.amount,
      } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: first.id, paymentIntentId: intent.id });

      await expect(create(user, 833)).to.be.rejectedWith(UserInactiveError);
    });

    it.each([true, false])('refuses any amount while a payout request waits, with active %s', async (active) => {
      const user = await saveUser(active, -833);
      await new PayoutRequestSeeder().init(user);
      await expect(create(user, 833)).to.be.rejectedWith(UserInactiveError);
      await expect(create(user, 1000)).to.be.rejectedWith(UserInactiveError);
    });

    it('accepts any amount for an active account in debt', async () => {
      const user = await saveUser(true, -833);
      expect((await create(user, 5000)).status).to.equal(PaymentRequestStatus.PENDING);
    });
  });

  describe('getPublicPaymentRequest', () => {
    it('returns the request with the for relation populated for the public response', async () => {
      const created = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });

      const fetched = await ctx.service.getPublicPaymentRequest(created.id);
      expect(fetched).to.not.equal(null);
      // `for` is required by `asPublicPaymentRequestResponse` for forDisplayName.
      expect(fetched!.for).to.not.equal(null);
      expect(fetched!.for).to.not.equal(undefined);
      expect(fetched!.for.id).to.equal(ctx.member.id);
      // The trimmed lookup is enough for the public response shape.
      expect(PaymentRequestService.asPublicPaymentRequestResponse(fetched!).forDisplayName)
        .to.be.a('string').and.not.empty;
    });

    it('returns undefined for an unknown id', async () => {
      const fetched = await ctx.service.getPublicPaymentRequest(
        '00000000-0000-0000-0000-000000000000',
      );
      expect(fetched).to.be.undefined;
    });
  });

  describe('derived status', () => {
    it('PENDING -> PAID when paidAt is set', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      expect(r.status).to.equal(PaymentRequestStatus.PENDING);
      const paid = await ctx.service.markPaid(r);
      expect(paid.status).to.equal(PaymentRequestStatus.PAID);
    });

    it('PENDING -> CANCELLED when cancelled', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const cancelled = await ctx.service.cancelPaymentRequest(r, ctx.admin);
      expect(cancelled.status).to.equal(PaymentRequestStatus.CANCELLED);
      expect(cancelled.cancelledBy!.id).to.equal(ctx.admin.id);
    });

    it('PENDING -> EXPIRED when expiresAt passes', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 500),
      });
      expect(r.status).to.equal(PaymentRequestStatus.PENDING);
      // Simulate the clock rolling past expiry.
      r.expiresAt = new Date(Date.now() - 1000);
      expect(r.status).to.equal(PaymentRequestStatus.EXPIRED);
    });

    it('PAID precedence beats EXPIRED', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 1000),
      });
      r.paidAt = new Date();
      r.expiresAt = new Date(Date.now() - 1000);
      expect(r.status).to.equal(PaymentRequestStatus.PAID);
    });
  });

  describe('state machine', () => {
    it('rejects cancelling a PAID request', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      await ctx.service.markPaid(r);
      await expect(ctx.service.cancelPaymentRequest(r, ctx.admin))
        .to.be.rejectedWith(IllegalPaymentRequestTransitionError);
    });

    it('rejects cancelling a CANCELLED request', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      await ctx.service.cancelPaymentRequest(r, ctx.admin);
      await expect(ctx.service.cancelPaymentRequest(r, ctx.admin))
        .to.be.rejectedWith(IllegalPaymentRequestTransitionError);
    });

    it('markPaid is idempotent on PAID', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const firstPaid = await ctx.service.markPaid(r);
      const firstPaidAt = firstPaid.paidAt;
      const again = await ctx.service.markPaid(firstPaid);
      expect(again.paidAt).to.deep.equal(firstPaidAt);
    });

    it('markPaid refuses CANCELLED', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const cancelled = await ctx.service.cancelPaymentRequest(r, ctx.admin);
      await expect(ctx.service.markPaid(cancelled))
        .to.be.rejectedWith(IllegalPaymentRequestTransitionError);
    });

    it('markPaid promotes EXPIRED requests to PAID (late webhook)', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      // Force-expire by rewriting expiry.
      r.expiresAt = new Date(Date.now() - 1000);
      await PaymentRequest.save(r);
      expect(r.status).to.equal(PaymentRequestStatus.EXPIRED);
      const paid = await ctx.service.markPaid(r);
      expect(paid.status).to.equal(PaymentRequestStatus.PAID);
    });
  });

  describe('markFulfilledExternally', () => {
    const fulfillExternally = (request: PaymentRequest, reason: string, actor: User) => ctx.connection.manager.transaction(
      (manager) => new PaymentRequestService(manager).markFulfilledExternally(request, reason, actor),
    );

    it('rejects a request that another request already paid, even when given a stale copy', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(2500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const stale = await PaymentRequest.findOne({ where: { id: r.id } });
      await fulfillExternally(r, 'First', ctx.admin);

      const transferCountBefore = await Transfer.count();
      await expect(fulfillExternally(stale, 'Second', ctx.admin))
        .to.eventually.be.rejectedWith(IllegalPaymentRequestTransitionError);
      expect(await Transfer.count()).to.equal(transferCountBefore);
    });

    it('creates a void->user Transfer and flips to PAID', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(2500),
        expiresAt: new Date(Date.now() + 86400000),
      });

      const transferCountBefore = await Transfer.count();
      const updated = await fulfillExternally(
        r, 'Bank transfer, ref 12345', ctx.admin,
      );

      expect(updated.status).to.equal(PaymentRequestStatus.PAID);
      expect(updated.fulfilledBy).to.not.equal(null);
      expect(updated.fulfilledBy!.id).to.equal(ctx.admin.id);
      const transferCountAfter = await Transfer.count();
      expect(transferCountAfter).to.equal(transferCountBefore + 1);

      const newTransfer = (await Transfer.find({
        relations: { to: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        take: 1,
      }))[0];
      expect(newTransfer.to.id).to.equal(ctx.member.id);
      expect(newTransfer.description).to.include(r.id);
      expect(newTransfer.description).to.include('Bank transfer, ref 12345');
      // Actor id is recorded in the description so the Transfer row alone
      // identifies the admin that triggered the escape hatch.
      expect(newTransfer.description).to.include(`by ${ctx.admin.id}`);
      expect(newTransfer.amountInclVat.getAmount()).to.equal(2500);
    });

    it('persists fulfilledBy across a reload', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(400),
        expiresAt: new Date(Date.now() + 86400000),
      });
      await fulfillExternally(r, 'cash', ctx.admin);
      const reloaded = await ctx.service.getPaymentRequest(r.id);
      expect(reloaded).to.not.equal(null);
      expect(reloaded!.fulfilledBy).to.not.equal(null);
      expect(reloaded!.fulfilledBy!.id).to.equal(ctx.admin.id);
    });

    it('refuses to run without a reason', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(100),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const error = await fulfillExternally(r, '   ', ctx.admin)
        .then((): unknown => undefined, (e: unknown) => e);
      expect(error).to.be.instanceOf(InvalidPaymentRequestError);
      expect((error as InvalidPaymentRequestError).code).to.equal('REASON_REQUIRED');
    });

    it('refuses to run without an actor', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(100),
        expiresAt: new Date(Date.now() + 86400000),
      });
      await expect(fulfillExternally(r, 'cash', null as unknown as User))
        .to.be.rejectedWith(/actor/);
    });

    it('rejects a reason that would overflow the transfer description column', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(100),
        expiresAt: new Date(Date.now() + 86400000),
      });
      // Reason of 255 chars guarantees overflow once combined with the prefix.
      const error = await fulfillExternally(r, 'x'.repeat(255), ctx.admin)
        .then((): unknown => undefined, (e: unknown) => e);
      expect(error).to.be.instanceOf(InvalidPaymentRequestError);
      expect((error as InvalidPaymentRequestError).code).to.equal('REASON_TOO_LONG');
    });

    it('refuses to credit a soft-deleted beneficiary', async () => {
      const beneficiary = await User.save({
        firstName: 'Deleted Mark Fulfilled',
        type: UserType.MEMBER,
        active: true,
      } as User);
      let requestId: string | undefined;
      try {
        const r = await ctx.service.createPaymentRequest({
          for: beneficiary,
          createdBy: ctx.admin,
          amount: DineroTransformer.Instance.from(100),
          expiresAt: new Date(Date.now() + 86400000),
        });
        requestId = r.id;
        await User.update(beneficiary.id, { deleted: true });
        const transferCountBefore = await Transfer.count();
        await expect(fulfillExternally(r, 'cash', ctx.admin))
          .to.be.rejectedWith(ConflictError);
        expect(await Transfer.count()).to.equal(transferCountBefore);
        expect((await ctx.service.getPaymentRequest(r.id))!.status)
          .to.equal(PaymentRequestStatus.PENDING);
      } finally {
        if (requestId) await PaymentRequest.delete({ id: requestId });
        await User.delete(beneficiary.id);
      }
    });

    it('refuses a non-PENDING source', async () => {
      const r = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(100),
        expiresAt: new Date(Date.now() + 86400000),
      });
      await ctx.service.cancelPaymentRequest(r, ctx.admin);
      await expect(fulfillExternally(r, 'too late', ctx.admin))
        .to.be.rejectedWith(IllegalPaymentRequestTransitionError);
    });
  });

  describe('credit transfer link', () => {
    // The webhook builds a Stripe client but never calls Stripe, so these tests need no STRIPE_PRIVATE_KEY.
    let stripe: StripeClientStubs;

    beforeEach(() => {
      stripe = stubStripeClient();
    });

    afterEach(() => {
      stripe.factory.restore();
    });

    afterAll(async () => {
      // Clear both sets of dependants before the listing fixtures replace the requests.
      await Transfer.createQueryBuilder().delete().where('paymentRequestId IS NOT NULL').execute();
      await PaymentRequestAttempt.createQueryBuilder().delete().execute();
    });

    const create = () => ctx.service.createPaymentRequest({
      for: ctx.member,
      createdBy: ctx.admin,
      amount: DineroTransformer.Instance.from(1750),
      expiresAt: new Date(Date.now() + 86400000),
    });

    async function startAttempt(request: PaymentRequest, name = 'link') {
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_${name}_${request.id}`,
        amount: DineroTransformer.Instance.from(1750),
      } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: request.id, paymentIntentId: intent.id });
      return intent;
    }

    const credits = (request: PaymentRequest) => Transfer.findBy({ paymentRequest: { id: request.id } });

    async function expectOneRefusal(
      request: PaymentRequest,
      intent: StripePaymentIntent,
      status: PaymentRequestStatus,
      forId = ctx.member.id,
      reason: 'already_closed' | 'deleted_beneficiary' = 'already_closed',
    ) {
      const entries = await AuditLogEntry.findBy({
        action: AuditAction.PAYMENT_REQUEST_SETTLE_REFUSED, entityId: request.id,
      });
      expect(entries).to.have.length(1);
      expect(entries[0].entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entries[0].actor).to.be.null;
      expect(entries[0].systemActor).to.equal(SystemActor.STRIPE);
      expect(entries[0].changes).to.deep.equal({
        forId,
        amount: intent.amount.toObject(),
        status,
        stripeId: intent.stripeId,
        reason,
      });
    }

    const countSettlements = (request: PaymentRequest) => AuditLogEntry.countBy({
      action: AuditAction.PAYMENT_REQUEST_SETTLE, entityId: request.id,
    });

    it('links the Stripe credit and marks a pending request paid', async () => {
      const request = await create();
      const intent = await startAttempt(request);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const [credit] = await credits(request);
      expect(credit.toId).to.equal(ctx.member.id);
      expect(credit.amountInclVat.getAmount()).to.equal(1750);
      expect((await PaymentRequest.findOneByOrFail({ id: request.id })).status).to.equal(PaymentRequestStatus.PAID);
    });

    it('does not credit again when Stripe succeeds after external fulfilment', async () => {
      const request = await create();
      const intent = await startAttempt(request);
      await ctx.connection.manager.transaction(
        (manager) => new PaymentRequestService(manager)
          .markFulfilledExternally(request, 'Bank transfer', ctx.admin, [intent.id]),
      );
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const linked = await credits(request);
      expect(linked).to.have.length(1);
      expect(linked[0].description).to.include('Bank transfer');
      const saved = await PaymentRequest.findOneOrFail({ where: { id: request.id }, relations: { fulfilledBy: true } });
      expect(saved.fulfilledBy.id).to.equal(ctx.admin.id);
      await expectOneRefusal(request, intent, PaymentRequestStatus.PAID);
      expect(await countSettlements(request)).to.equal(0);
    });

    it('records the settlement in the audit log with the Stripe system actor', async () => {
      const request = await create();
      const intent = await startAttempt(request);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const [credit] = await credits(request);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_SETTLE, entityId: request.id },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(request.id);
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(entry.changes).to.deep.equal({
        forId: ctx.member.id,
        amount: request.amount.toObject(),
        transferId: credit.id,
      });
      expect(await AuditLogEntry.countBy({
        action: AuditAction.PAYMENT_REQUEST_SETTLE_REFUSED, entityId: request.id,
      })).to.equal(0);
    });

    it('credits once when two checkouts of the same request succeed', async () => {
      const request = await create();
      const first = await startAttempt(request);
      const second = await startAttempt(request, 'second');
      stripe.paymentIntentsRetrieve.resolves({ status: 'succeeded' });
      await new StripeWebhookService().createNewPaymentIntentStatus(first.id, StripePaymentIntentState.SUCCEEDED);
      await new StripeWebhookService().createNewPaymentIntentStatus(second.id, StripePaymentIntentState.SUCCEEDED);
      const linked = await credits(request);
      expect(linked.map((credit) => credit.description)).to.deep.equal([first.stripeId]);
      await expectOneRefusal(request, second, PaymentRequestStatus.PAID);
      expect(await countSettlements(request)).to.equal(1);
    });

    it('cancels the other checkouts once one is paid, except one that is being paid', async () => {
      const request = await create();
      const paid = await startAttempt(request);
      const processing = await startAttempt(request, 'processing');
      const abandoned = await startAttempt(request, 'abandoned');
      stripe.paymentIntentsRetrieve.withArgs(processing.stripeId).resolves({ status: 'processing' });
      stripe.paymentIntentsRetrieve.withArgs(abandoned.stripeId).resolves({ status: 'requires_payment_method' });
      stripe.paymentIntentsCancel.resolves({ status: 'canceled' });

      await new StripeWebhookService().createNewPaymentIntentStatus(paid.id, StripePaymentIntentState.SUCCEEDED);

      // The other checkouts are cancelled in the background, after the settlement commits.
      await vi.waitFor(async () => {
        const open = await ctx.service.getOpenPaymentIntents(request.id);
        expect(open.map((intent) => intent.id)).to.deep.equal([processing.id]);
      });
      expect(stripe.paymentIntentsCancel).to.have.been.calledOnceWith(abandoned.stripeId);
    });

    it('keeps cancelling remaining checkouts when cancelling one fails at Stripe', async () => {
      const request = await create();
      const paid = await startAttempt(request);
      const failing = await startAttempt(request, 'failing');
      const other = await startAttempt(request, 'other');
      stripe.paymentIntentsRetrieve.withArgs(failing.stripeId).rejects(new Error('Stripe transient error'));
      stripe.paymentIntentsRetrieve.withArgs(other.stripeId).resolves({ status: 'requires_payment_method' });
      stripe.paymentIntentsCancel.resolves({ status: 'canceled' });

      const error = sinon.stub(Object.getPrototypeOf(getConfiguredLogger('PaymentRequestCheckoutService')), 'error');
      try {
        await new StripeWebhookService().createNewPaymentIntentStatus(paid.id, StripePaymentIntentState.SUCCEEDED);
        await vi.waitFor(async () => {
          const open = await ctx.service.getOpenPaymentIntents(request.id);
          expect(open.map((intent) => intent.id)).to.deep.equal([failing.id]);
          expect(error).to.have.been.calledOnce;
        });
        expect(stripe.paymentIntentsCancel).to.have.been.calledOnceWith(other.stripeId);
      } finally {
        error.restore();
      }
    });

    it('does not credit a cancelled request, and records the payment for a refund', async () => {
      const request = await create();
      const intent = await startAttempt(request);
      await ctx.service.cancelPaymentRequest(request, ctx.admin, [intent.id]);
      const error = sinon.stub(Object.getPrototypeOf(getConfiguredLogger('PaymentRequestService')), 'error');
      try {
        await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
        expect(error).to.have.been.calledOnceWith('payment_request.settle.already_closed', {
          paymentRequestId: request.id,
          status: PaymentRequestStatus.CANCELLED,
          paymentIntentId: intent.id,
          stripeId: intent.stripeId,
        });
      } finally {
        error.restore();
      }
      expect(await credits(request)).to.be.empty;
      expect((await PaymentRequest.findOneByOrFail({ id: request.id })).status).to.equal(PaymentRequestStatus.CANCELLED);

      await expectOneRefusal(request, intent, PaymentRequestStatus.CANCELLED);
      expect(await countSettlements(request)).to.equal(0);
    });

    it('does not credit a request whose beneficiary was deleted, and records the payment for a refund', async () => {
      const beneficiary = await User.save({
        firstName: 'Deleted beneficiary', type: UserType.MEMBER, active: true,
      } as User);
      const request = await ctx.service.createPaymentRequest({
        for: beneficiary,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1750),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const intent = await startAttempt(request);
      await User.update(beneficiary.id, { deleted: true });

      const error = sinon.stub(Object.getPrototypeOf(getConfiguredLogger('PaymentRequestService')), 'error');
      try {
        await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
        expect(error).to.have.been.calledOnceWith('payment_request.settle.deleted_beneficiary', {
          paymentRequestId: request.id,
          status: PaymentRequestStatus.PENDING,
          paymentIntentId: intent.id,
          stripeId: intent.stripeId,
        });
      } finally {
        error.restore();
      }
      expect(await credits(request)).to.be.empty;
      expect((await PaymentRequest.findOneByOrFail({ id: request.id })).status).to.equal(PaymentRequestStatus.PENDING);
      await expectOneRefusal(request, intent, PaymentRequestStatus.PENDING, beneficiary.id, 'deleted_beneficiary');
      expect(await countSettlements(request)).to.equal(0);
    });
  });

  describe('listing with status filter', () => {
    beforeAll(async () => {
      // Clear any rows from earlier tests before seeding the known distribution.
      // TypeORM rejects `.delete({})` (empty criteria); `.clear()` uses TRUNCATE
      // which MariaDB refuses on a table referenced by a foreign key. Use the
      // query builder to emit a plain DELETE with no WHERE.
      await PaymentRequest.createQueryBuilder().delete().execute();
      await new PaymentRequestSeeder().seed([ctx.member, ctx.invoiceUser], ctx.admin, 8);
    });

    it('returns all statuses when no filter is provided', async () => {
      const [rows, total] = await ctx.service.getPaymentRequests({});
      expect(total).to.equal(8);
      expect(rows.length).to.equal(8);
    });

    it('filters by derived status', async () => {
      const [pending] = await ctx.service.getPaymentRequests({
        status: [PaymentRequestStatus.PENDING],
      });
      expect(pending.every((r) => r.status === PaymentRequestStatus.PENDING)).to.equal(true);
    });

    it('paginates with derived status filter', async () => {
      const [page] = await ctx.service.getPaymentRequests(
        { status: [PaymentRequestStatus.PAID] },
        { take: 1, skip: 0 },
      );
      expect(page.length).to.be.at.most(1);
    });

    it('filters by forId', async () => {
      const [rows] = await ctx.service.getPaymentRequests({ forId: ctx.member.id });
      expect(rows.every((r) => r.for.id === ctx.member.id)).to.equal(true);
    });

    it('orders requests with the same createdAt by descending id across pages', async () => {
      const createdAt = new Date('2021-01-01T00:00:00.000Z');
      const ids = [
        '00000000-0000-0000-0000-00000000000a',
        '00000000-0000-0000-0000-00000000000b',
        '00000000-0000-0000-0000-00000000000c',
        '00000000-0000-0000-0000-00000000000d',
      ];
      for (const id of ids) {
        const created = await ctx.service.createPaymentRequest({
          for: ctx.member,
          createdBy: ctx.admin,
          amount: DineroTransformer.Instance.from(500),
          expiresAt: new Date(Date.now() + 86400000),
        });
        await ctx.connection.query(
          'UPDATE payment_request SET id = ?, createdAt = ? WHERE id = ?',
          [id, toMySQLString(createdAt), created.id],
        );
      }
      try {
        const filter = {
          forId: ctx.member.id,
          fromDate: new Date('2020-12-31T00:00:00.000Z'),
          tillDate: new Date('2021-01-02T00:00:00.000Z'),
        };
        const paged: string[] = [];
        for (let skip = 0; skip < ids.length; skip += 1) {
          const [page, total] = await ctx.service.getPaymentRequests(filter, { take: 1, skip });
          expect(total).to.equal(ids.length);
          paged.push(...page.map((r) => r.id));
        }
        expect(paged).to.deep.equal([...ids].reverse());
      } finally {
        await PaymentRequest.createQueryBuilder().delete().whereInIds(ids).execute();
      }
    });
  });
});
