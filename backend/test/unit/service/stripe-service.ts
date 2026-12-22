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
import Stripe from 'stripe';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripeService, { StripeFactory } from '../../../src/service/stripe-service';
import AuditService from '../../../src/service/audit-service';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import BalanceResponse from '../../../src/controller/response/balance-response';
import { StripeRequest } from '../../../src/controller/request/stripe-request';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { DepositSeeder, UserSeeder } from '../../seed';

const shouldSkipStripe = (process.env.STRIPE_PUBLIC_KEY === '' || process.env.STRIPE_PUBLIC_KEY === undefined
  || process.env.STRIPE_PRIVATE_KEY === '' || process.env.STRIPE_PRIVATE_KEY === undefined);

describe.skipIf(shouldSkipStripe)('StripeService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    users: User[],
    stripeDeposits: StripeDeposit[],
    stripeService: StripeService,
    dineroTransformer: DineroTransformer,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { stripeDeposits } = await new DepositSeeder().seed(users);

    const stripeService = new StripeService();
    const dineroTransformer = DineroTransformer.Instance;

    ctx = {
      connection,
      users,
      stripeDeposits,
      stripeService,
      dineroTransformer,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getProcessingStripeDepositsFromUser', () => {
    it('should return the correct deposits', async () => {
      const processingDeposits = ctx.stripeDeposits.filter((d) => {
        return !d.transfer
          && d.stripePaymentIntent.paymentIntentStatuses.length === 2
          && d.stripePaymentIntent.paymentIntentStatuses
            .some((s) => s.state === StripePaymentIntentState.PROCESSING);
      });

      const user = processingDeposits[0].to;
      const depositsFromUser = processingDeposits.filter((d) => d.to.id === user.id);

      const deposits = await StripeService.getProcessingStripeDepositsFromUser(user.id);
      expect(depositsFromUser.length).to.equal(deposits.length);
      deposits.forEach((d) => {
        expect(d.to.id).to.equal(user.id);
        const states = d.stripePaymentIntent.paymentIntentStatuses
          .map((s) => s.state);
        expect(states[states.length - 1]).to.equal(StripePaymentIntentState.PROCESSING);
      });
    });

    it('should exclude processing deposits that later failed or were cancelled', async () => {
      const user = ctx.users[0];
      const makeDepositWithStates = async (suffix: string, states: StripePaymentIntentState[]) => {
        const intent = await StripePaymentIntent.save(Object.assign(new StripePaymentIntent(), {
          stripeId: `pi_proc_test_${suffix}`,
          amount: ctx.dineroTransformer.from(1000),
        }));
        for (const state of states) {
          // eslint-disable-next-line no-await-in-loop
          await StripePaymentIntentStatus.save(Object.assign(new StripePaymentIntentStatus(), {
            stripePaymentIntent: intent,
            state,
          }));
        }
        return StripeDeposit.save(Object.assign(new StripeDeposit(), {
          to: user,
          stripePaymentIntent: intent,
        }));
      };

      const stillProcessing = await makeDepositWithStates('open', [StripePaymentIntentState.PROCESSING]);
      const laterFailed = await makeDepositWithStates('failed', [
        StripePaymentIntentState.PROCESSING,
        StripePaymentIntentState.FAILED,
      ]);
      const laterCancelled = await makeDepositWithStates('cancelled', [
        StripePaymentIntentState.PROCESSING,
        StripePaymentIntentState.CANCELLED,
      ]);
      try {
        const resultIds = (await StripeService.getProcessingStripeDepositsFromUser(user.id)).map((d) => d.id);
        expect(resultIds).to.include(stillProcessing.id);
        expect(resultIds).to.not.include(laterFailed.id);
        expect(resultIds).to.not.include(laterCancelled.id);
      } finally {
        for (const dep of [stillProcessing, laterFailed, laterCancelled]) {
          // eslint-disable-next-line no-await-in-loop
          await StripeDeposit.delete(dep.id);
          // eslint-disable-next-line no-await-in-loop
          await StripePaymentIntentStatus.delete({ stripePaymentIntent: { id: dep.stripePaymentIntent.id } });
          // eslint-disable-next-line no-await-in-loop
          await StripePaymentIntent.delete(dep.stripePaymentIntent.id);
        }
      }
    });
  });

  describe('createStripeDeposit', () => {
    it('should correctly create a payment intent', async () => {
      const countBefore = await StripeDeposit.count();

      const { deposit, clientSecret } = await ctx.stripeService.createStripeDeposit(
        ctx.users[0], ctx.dineroTransformer.from(1500),
      );

      expect(deposit).to.not.be.undefined;
      expect(clientSecret).to.be.a('string');

      const countAfter = await StripeDeposit.count();
      const stripeDeposit = await StripeService.getStripeDeposit(deposit.id);

      expect(stripeDeposit).to.not.be.undefined;
      expect(stripeDeposit.id).to.equal(deposit.id);
      expect(countAfter).to.equal(countBefore + 1);

      expect(deposit.stripePaymentIntent.stripeId).to.equal(stripeDeposit.stripePaymentIntent.stripeId);
      expect(stripeDeposit.stripePaymentIntent.paymentIntentStatuses.length).to.equal(0);
    });
  });
});

describe('validateStripeRequestMinimumAmount', async () => {
  it('should accept 10 euros if user is in the positive', () => {
    const balance = { amount: {
      amount: 1,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should accept 10 euros if user balance is exactly zero', () => {
    const balance = { amount: {
      amount: 0,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should disallow 9 euros if user is in the positive', () => {
    const balance = { amount: {
      amount: 1,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 900,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.false;
  });
  it('should disallow 9 euros if user balance is exactly zero', () => {
    const balance = { amount: {
      amount: 0,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 900,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.false;
  });
  it('should accept 10 euros if user less than 10 euros in the negative', () => {
    const balance = {
      amount: {
        amount: -800,
        currency: 'EUR',
        precision: 2,
      },
    } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 5 euros if user is 5 euros in the negative', () => {
    const balance = {
      amount: {
        amount: -500,
        currency: 'EUR',
        precision: 2,
      },
    } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 500,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 11 euros if user is 10 euros in the negative', () => {
    const balance = {
      amount: {
        amount: -1000,
        currency: 'EUR',
        precision: 2,
      },
    } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1100,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 8,33 euros if user is -8,33', () => {
    const balance = { amount: {
      amount: -833,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 833,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMinimumAmount(balance, request);
    expect(res).to.be.true;
  });
});

describe('startStripeDeposit', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    user: User,
  };
  let factoryStub: sinon.SinonStub;
  let paymentIntentsCreateStub: sinon.SinonStub;
  let paymentIntentsRetrieveStub: sinon.SinonStub;
  let paymentIntentsCancelStub: sinon.SinonStub;

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const user = await User.save({
      firstName: 'Depositor', lastName: 'Test', type: UserType.MEMBER, active: true,
    });
    ctx = { connection, user };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  beforeEach(() => {
    paymentIntentsCreateStub = sinon.stub().resolves({ id: 'pi_deposit_audit', client_secret: 'secret_test' });
    paymentIntentsRetrieveStub = sinon.stub().resolves({ id: 'pi_deposit_audit', client_secret: 'secret_test' });
    paymentIntentsCancelStub = sinon.stub().resolves({ status: 'canceled' });
    // Only the payment intent methods used by the deposit flow are needed.
    const stripeClient = {
      paymentIntents: {
        create: paymentIntentsCreateStub,
        retrieve: paymentIntentsRetrieveStub,
        cancel: paymentIntentsCancelStub,
      },
    } as unknown as Stripe;
    factoryStub = sinon.stub(StripeFactory, 'create').returns(stripeClient);
  });

  afterEach(() => {
    factoryStub.restore();
  });

  it('records a new deposit once with the user as actor, also on replay', async () => {
    const service = new StripeService();
    const amount = DineroTransformer.Instance.from(1000);

    const first = await service.startStripeDeposit(ctx.user, amount, 'deposit-key-1');
    if (!('deposit' in first)) expect.fail('Expected the deposit start to succeed');
    const second = await service.startStripeDeposit(ctx.user, amount, 'deposit-key-1');
    expect('deposit' in second).to.be.true;

    const deposit = first.deposit;
    const entries = await AuditLogEntry.find({
      where: { action: AuditAction.STRIPE_DEPOSIT_CREATE, entityId: String(deposit.id) },
    });
    expect(entries).to.have.length(1);
    expect(entries[0].entityType).to.equal(AuditEntityType.STRIPE_DEPOSIT);
    expect(entries[0].entityId).to.equal(String(deposit.id));
    expect(entries[0].actor.id).to.equal(ctx.user.id);
    expect(entries[0].systemActor).to.be.null;
    expect(entries[0].changes).to.deep.equal({
      toId: ctx.user.id,
      amount: amount.toObject(),
    });
    expect(JSON.stringify(entries[0])).to.not.include('secret_test');
    expect(paymentIntentsCreateStub).to.have.been.calledOnce;
    expect(paymentIntentsRetrieveStub).to.have.been.calledOnce;
  });

  it('writes no audit entry when a deposit start is refused', async () => {
    const service = new StripeService();
    const before = await AuditLogEntry.count({ where: { action: AuditAction.STRIPE_DEPOSIT_CREATE } });
    const result = await service.startStripeDeposit(
      ctx.user, DineroTransformer.Instance.from(500), 'deposit-key-refused',
    );

    expect(result).to.deep.equal({ error: 'AMOUNT_TOO_LOW' });
    expect(await AuditLogEntry.count({ where: { action: AuditAction.STRIPE_DEPOSIT_CREATE } })).to.equal(before);
    expect(paymentIntentsCreateStub).to.not.have.been.called;
  });

  it('cancels the new intent when the audit entry cannot be written', async () => {
    const service = new StripeService();
    const auditStub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
    paymentIntentsCreateStub.resolves({ id: 'pi_deposit_audit_failed', client_secret: 'secret_test' });
    try {
      await expect(service.startStripeDeposit(
        ctx.user, DineroTransformer.Instance.from(1000), 'deposit-key-failed',
      )).to.eventually.be.rejectedWith('audit failed');
    } finally {
      auditStub.restore();
    }

    expect(paymentIntentsCancelStub).to.have.been.calledOnceWith('pi_deposit_audit_failed');
    expect(await StripePaymentIntent.countBy({ stripeId: 'pi_deposit_audit_failed' })).to.equal(0);
  });

  it('records a deposit created via createStripeDeposit in the audit log', async () => {
    const service = new StripeService();
    const amount = DineroTransformer.Instance.from(1200);
    paymentIntentsCreateStub.resolves({ id: 'pi_direct_deposit_audit', client_secret: 'secret_direct' });

    const { deposit } = await service.createStripeDeposit(ctx.user, amount);

    const entry = await AuditLogEntry.findOne({
      where: { action: AuditAction.STRIPE_DEPOSIT_CREATE, entityId: String(deposit.id) },
    });
    expect(entry).to.not.be.null;
    expect(entry.entityType).to.equal(AuditEntityType.STRIPE_DEPOSIT);
    expect(entry.actor.id).to.equal(ctx.user.id);
    expect(entry.systemActor).to.be.null;
    expect(entry.changes).to.deep.equal({
      toId: ctx.user.id,
      amount: amount.toObject(),
    });
  });
});

describe('validateStripeRequestMaximumAmount', async () => {
  it('should allow 10 euros if user is in the positive significantly less than 150 euros', () => {
    const balance = { amount: {
      amount: 1,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 10 euros if user is balance will become exactly 150 euros', () => {
    const balance = { amount: {
      amount: 14000,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 150 euros if user balance is exactly zero', () => {
    const balance = { amount: {
      amount: 0,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 15000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 160 euros if user balance is more than 150 euros negative', () => {
    const balance = { amount: {
      amount: -16000,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 16000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow max balance if user balance is more than 150 euros negative', () => {
    const balance = { amount: {
      amount: -20000,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 35000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should allow 18,33 euros if user balance is exactly 131,67 euros', () => {
    const balance = { amount: {
      amount: 13167,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1833,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.true;
  });
  it('should disallow 10 euros if user balance will become more than 150 euros', () => {
    const balance = { amount: {
      amount: 14600,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 1000,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.false;
  });
  it('should disallow 155 euros if user balance is exactly zero', () => {
    const balance = { amount: {
      amount: 0,
      currency: 'EUR',
      precision: 2,
    } } as BalanceResponse;
    const request: StripeRequest = {
      amount: {
        amount: 15500,
        currency: 'EUR',
        precision: 2,
      },
    };
    const res = StripeService.validateStripeRequestMaximumAmount(balance, request);
    expect(res).to.be.false;
  });
});
