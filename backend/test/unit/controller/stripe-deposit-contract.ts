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

import { DataSource, EntitySubscriberInterface } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import sinon from 'sinon';
import Stripe from 'stripe';

import StripeController from '../../../src/controller/stripe-controller';
import User, { UserType } from '../../../src/entity/user/user';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState as State } from '../../../src/entity/stripe/stripe-payment-intent-status';
import Transfer from '../../../src/entity/transactions/transfer';
import { SELLER_ROLE } from '../../../src/rbac/default-roles';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { StripePaymentIntentResponse } from '../../../src/controller/response/stripe-response';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import StripeService, { DEPOSIT_RESERVATION_WINDOW_MS, StripeFactory } from '../../../src/service/stripe-service';
import { ensureProductionRoles, signTokenFor, tokenFor } from '../../helpers/user-factory';
import { toMySQLString } from '../../../src/helpers/timestamps';
import { PayoutRequestSeeder } from '../../seed';
import PayoutRequestStatus, { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';

const money = (amount: number) => DineroTransformer.Instance.from(amount);

describe('Stripe deposit contract', () => {
  let connection: DataSource;
  let specification: SwaggerSpecification;
  let localUser: User;
  let adminUser: User;
  let userToken: string;
  let adminToken: string;
  const app: Application = express();
  const createIntent = sinon.stub();
  const retrieveIntent = sinon.stub();
  const cancelIntent = sinon.stub();
  const amount = money(1950).toObject();
  const tokenHandler = new TokenHandler({
    algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
  });

  beforeAll(async () => {
    connection = await Database.initialize();
    await truncateAllTables(connection);
    adminUser = await User.save({ firstName: 'Admin', type: UserType.LOCAL_ADMIN, active: true });
    specification = await Swagger.initialize(app);
    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();
    adminToken = await signTokenFor(adminUser, tokenHandler);

    sinon.stub(StripeFactory, 'create').returns({
      paymentIntents: { create: createIntent, retrieve: retrieveIntent, cancel: cancelIntent },
    } as unknown as Stripe);
    const controller = new StripeController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/stripe', controller.getRouter());
  });

  beforeEach(async () => {
    localUser = await User.save({ firstName: 'User', type: UserType.LOCAL_USER, active: true });
    userToken = await signTokenFor(localUser, tokenHandler);
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  describe('POST /deposits', () => {
    const post = (body: object) => request(app).post('/stripe/deposits')
      .set('Authorization', `Bearer ${userToken}`).send(body);

    beforeEach(() => {
      createIntent.reset();
      cancelIntent.reset();
      createIntent.resolves({ id: 'pi_test', client_secret: 'secret_test' });
      cancelIntent.resolves({ status: 'canceled' });
    });

    it('creates an intent for the JWT user and returns its secret and deposit ID', async () => {
      const res = await post({ amount });
      expect(res.status).to.equal(201);
      expect(specification.validateModel('StripePaymentIntentResponse', res.body, false, true).valid).to.be.true;
      const paymentIntent: StripePaymentIntentResponse = res.body;
      expect(paymentIntent.clientSecret).to.equal('secret_test');
      expect(paymentIntent.stripeId).to.equal('pi_test');
      const deposit = await StripeDeposit.findOneByOrFail({ id: paymentIntent.id });
      expect(deposit.to.id).to.equal(localUser.id);
      expect(deposit.stripePaymentIntent.stripeId).to.equal(paymentIntent.stripeId);
      expect(createIntent).to.have.been.calledWithMatch({ amount: amount.amount, currency: amount.currency });
      const receipt = await request(app).get(`/stripe/deposits/${paymentIntent.id}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(receipt.body).to.deep.equal({ id: paymentIntent.id, amount, status: 'PENDING', transferId: null });
    });

    it('rolls back the local intent when its deposit cannot be saved', async () => {
      createIntent.resolves({ id: 'pi_prelink', client_secret: 'secret_test' });
      const subscriber: EntitySubscriberInterface = {
        listenTo: () => StripeDeposit,
        beforeInsert: () => { throw new Error('Deposit insert failed'); },
      };
      connection.subscribers.push(subscriber);
      try {
        expect((await post({ amount })).status).to.equal(500);
        expect(await StripePaymentIntent.countBy({ stripeId: 'pi_prelink' })).to.equal(0);
        expect(cancelIntent).to.have.been.calledOnceWith('pi_prelink');
      } finally {
        connection.subscribers.splice(connection.subscribers.indexOf(subscriber), 1);
      }
    });

    it('checks the cap again after calling Stripe and cancels the intent when it no longer fits', async () => {
      createIntent.callsFake(async () => {
        // Another process starts a deposit while this one waits on Stripe.
        const stripePaymentIntent = await StripePaymentIntent.save({
          stripeId: 'pi_elsewhere', amount: money(14000), paymentIntentStatuses: [],
        });
        await StripeDeposit.save({ to: localUser, stripePaymentIntent });
        return { id: 'pi_raced', client_secret: 'secret_raced' };
      });

      const res = await post({ amount });

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('AMOUNT_TOO_HIGH');
      expect(await StripePaymentIntent.countBy({ stripeId: 'pi_raced' })).to.equal(0);
      expect(cancelIntent).to.have.been.calledOnceWith('pi_raced');
    });

    it('does not call Stripe when the cap check refuses', async () => {
      const res = await post({ amount: money(15001).toObject() });

      expect(res.status).to.equal(400);
      expect(createIntent).not.to.have.been.called;
    });

    it.each([
      {}, { amount: null }, { amount: {} }, { amount: { amount: 1000 } },
      { amount: { ...amount, amount: 1000.5 } }, { amount: { ...amount, amount: '1000' } },
      { amount: { ...amount, amount: Number.MAX_SAFE_INTEGER + 1 } },
      { amount: { ...amount, currency: 'USD' } }, { amount: { ...amount, precision: 3 } },
      { amount, toId: 1 },
    ])('rejects invalid requests before calling Stripe: %j', async (body) => {
      const res = await post(body);
      expect(res.status).to.equal(400);
      expect(createIntent).not.to.have.been.called;
    });

    it.each([
      [-1, 'AMOUNT_TOO_LOW', 'Top-up amount is too low.'],
      [0, 'AMOUNT_TOO_LOW', 'Top-up amount is too low.'],
      [999, 'AMOUNT_TOO_LOW', 'Top-up amount is too low.'],
      [15001, 'AMOUNT_TOO_HIGH', 'Top-up amount is too high.'],
    ] as const)('returns a typed limit error for %i cents', async (value, code, message) => {
      const res = await post({ amount: money(value).toObject() });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({ code, message });
      expect(specification.validateModel('StripeDepositLimitResponse', res.body, false, true).valid).to.be.true;
      expect(createIntent).not.to.have.been.called;
    });

    it('requires authentication and deposit creation permission', async () => {
      expect((await request(app).post('/stripe/deposits').send({ amount })).status).to.equal(401);
      // Invoice accounts are not authorized buyers, so they cannot top up.
      const invoiceUser = await User.save({ firstName: 'Invoice', type: UserType.INVOICE, active: true });
      const invoiceToken = await signTokenFor(invoiceUser, tokenHandler);
      const res = await request(app).post('/stripe/deposits').set('Authorization', `Bearer ${invoiceToken}`).send({ amount });
      expect(res.status).to.equal(403);
      expect(createIntent).not.to.have.been.called;
    });

    it('accepts exact debt below the minimum', async () => {
      await Transfer.save({ fromId: localUser.id, amountInclVat: money(833) });
      createIntent.resolves({ id: 'pi_debt', client_secret: 'secret_test' });
      expect((await post({ amount: money(832).toObject() })).status).to.equal(400);
      expect((await post({ amount: money(833).toObject() })).status).to.equal(201);
      expect(createIntent).to.have.been.calledOnce;
    });

    it.each([
      ['an active', true], ['an inactive', false],
    ] as const)('refuses a debt of %s account that is too small for Stripe', async (_, active) => {
      await Transfer.save({ fromId: localUser.id, amountInclVat: money(49) });
      await User.update(localUser.id, { active });
      const res = await post({ amount: money(49).toObject() });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('AMOUNT_TOO_LOW');
      expect(createIntent).not.to.have.been.called;

      createIntent.resolves({ id: `pi_smallest_${localUser.id}`, client_secret: 'secret_test' });
      await Transfer.save({ fromId: localUser.id, amountInclVat: money(1) });
      expect((await post({ amount: money(50).toObject() })).status).to.equal(201);
    });

    it.each([null, '', '   '])('fails without persisting an unusable intent for secret %j', async (secret) => {
      createIntent.resolves({ id: 'pi_missing', client_secret: secret });
      const res = await post({ amount });
      expect(res.status).to.equal(500);
      expect(await StripePaymentIntent.existsBy({ stripeId: 'pi_missing' })).to.be.false;
    });
  });

  describe('POST /deposits with open deposits and retries', () => {
    let sequence = 0;
    const post = (value: number, key?: string, token = userToken) => {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (key !== undefined) headers['Idempotency-Key'] = key;
      return request(app).post('/stripe/deposits').set(headers).send({ amount: money(value).toObject() });
    };
    const fund = (value: number) => Transfer.save({ toId: localUser.id, amountInclVat: money(value) });

    beforeEach(() => {
      createIntent.reset();
      retrieveIntent.reset();
      createIntent.callsFake(async () => {
        sequence += 1;
        const id = sequence;
        // Slow enough that a concurrent request checks the cap before this one saves.
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { id: `pi_open_${id}`, client_secret: `secret_open_${id}` };
      });
      retrieveIntent.callsFake(async (id: string) => ({ id, client_secret: id.replace('pi_', 'secret_') }));
    });

    it('counts open deposits against the balance cap until they are cancelled, also after a failure', async () => {
      await fund(13000);
      const first = await post(1000);
      expect(first.status).to.equal(201);
      expect((await post(1000)).status).to.equal(201);
      const third = await post(1000);
      expect(third.status).to.equal(400);
      expect(third.body).to.deep.equal({ code: 'AMOUNT_TOO_HIGH', message: 'Top-up amount is too high.' });

      // A failed attempt can still be retried on the same intent, so it keeps its room.
      const { stripePaymentIntent } = await StripeDeposit.findOneByOrFail({ id: first.body.id });
      await StripePaymentIntentStatus.save({ stripePaymentIntent, state: State.FAILED });
      expect((await post(1000)).status).to.equal(400);

      await StripePaymentIntentStatus.save({ stripePaymentIntent, state: State.CANCELLED });
      expect((await post(1000)).status).to.equal(201);
      expect(createIntent).to.have.been.calledThrice;
    });

    it('lets only one of two concurrent starts pass the cap', async () => {
      await fund(13500);
      const statuses = (await Promise.all([post(1000), post(1000)])).map((res) => res.status);
      expect(statuses.sort()).to.deep.equal([201, 400]);
      expect(createIntent).to.have.been.calledOnce;
      expect(await StripeDeposit.countBy({ to: { id: localUser.id } })).to.equal(1);
    });

    it('returns the same deposit for a repeated key, even when the cap is now reached', async () => {
      await fund(14000);
      const first = await post(1000, 'tab-1');
      const again = await post(1000, 'tab-1');
      expect(first.status).to.equal(201);
      expect(again.status).to.equal(201);
      expect(again.body).to.deep.equal(first.body);
      expect(createIntent).to.have.been.calledOnce;
      // Stripe would replay a saved 500 for the same key, so it never sees the client's key.
      expect(createIntent.firstCall.args[1]).to.be.undefined;
      expect(retrieveIntent).to.have.been.calledOnceWith(first.body.stripeId);
      expect((await post(1000, 'tab-2')).status).to.equal(400);
    });

    it('creates one deposit for concurrent requests with the same key', async () => {
      const responses = await Promise.all([post(1000, 'double-tap'), post(1000, 'double-tap')]);
      expect(responses.map((res) => res.status)).to.deep.equal([201, 201]);
      expect(responses[0].body.id).to.equal(responses[1].body.id);
      expect(responses[0].body.clientSecret).to.equal(responses[1].body.clientSecret);
      expect(createIntent).to.have.been.calledOnce;
    });

    it('refuses a key reused with another amount', async () => {
      expect((await post(1000, 'reused')).status).to.equal(201);
      const res = await post(2000, 'reused');
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('IDEMPOTENCY_KEY_REUSED');
      expect(specification.validateModel('IdempotencyKeyErrorResponse', res.body, false, true).valid).to.be.true;
      expect(createIntent).to.have.been.calledOnce;
    });

    it('scopes keys to the user', async () => {
      const other = await User.save({ firstName: 'Other', type: UserType.LOCAL_USER, active: true });
      const otherToken = await signTokenFor(other, tokenHandler);
      const mine = await post(1000, 'shared');
      const theirs = await post(1000, 'shared', otherToken);
      expect(mine.status).to.equal(201);
      expect(theirs.status).to.equal(201);
      expect(theirs.body.id).to.not.equal(mine.body.id);
      expect(createIntent).to.have.been.calledTwice;
    });

    it.each(['', 'has space', 'é', 'x'.repeat(256)])('rejects Idempotency-Key %j before calling Stripe', async (key) => {
      const res = await post(1000, key);
      expect(res.status).to.equal(400);
      expect(createIntent).not.to.have.been.called;
    });

    it('treats idempotency keys as case-sensitive', async () => {
      const upper = await post(1000, 'Key-Case');
      const lower = await post(1000, 'key-case');
      expect(upper.status).to.equal(201);
      expect(lower.status).to.equal(201);
      expect(lower.body.id).to.not.equal(upper.body.id);
    });

    it('releases the per-user deposit lock after a Stripe error', async () => {
      createIntent.onFirstCall().rejects(new Error('Stripe transient error'));
      expect((await post(1000, 'retry-after-fail')).status).to.equal(500);
      expect((await post(1000, 'retry-after-fail')).status).to.equal(201);
    });

    it('accepts a 255 character key', async () => {
      expect((await post(1000, 'k'.repeat(255))).status).to.equal(201);
    });
  });

  describe('POST /deposits for inactive accounts and waiting payout requests', () => {
    let sequence = 0;
    const post = (value: number, key?: string) => {
      const headers: Record<string, string> = { Authorization: `Bearer ${userToken}` };
      if (key !== undefined) headers['Idempotency-Key'] = key;
      return request(app).post('/stripe/deposits').set(headers).send({ amount: money(value).toObject() });
    };
    const charge = (value: number) => Transfer.save({ fromId: localUser.id, amountInclVat: money(value) });
    const fund = (value: number) => Transfer.save({ toId: localUser.id, amountInclVat: money(value) });
    const deactivate = () => User.update(localUser.id, { active: false });
    const expectInactive = (res: { status: number, body: { code: string } }) => {
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_INACTIVE');
      expect(specification.validateModel('UserInactiveErrorResponse', res.body, false, true).valid).to.be.true;
    };
    const expectPayoutOpen = (res: { status: number, body: { code: string } }) => {
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('PAYOUT_REQUEST_OPEN');
      expect(specification.validateModel('PayoutRequestOpenErrorResponse', res.body, false, true).valid).to.be.true;
    };
    /** Makes an open intent older than the time that an unpaid checkout blocks other payments. */
    const age = (stripeId: string) => connection.query(
      'UPDATE stripe_payment_intent SET createdAt = ? WHERE stripeId = ?',
      [toMySQLString(new Date(Date.now() - DEPOSIT_RESERVATION_WINDOW_MS - 60000)), stripeId],
    );

    beforeEach(() => {
      createIntent.reset();
      retrieveIntent.reset();
      cancelIntent.reset();
      createIntent.callsFake(async () => {
        sequence += 1;
        return { id: `pi_inactive_${sequence}`, client_secret: `secret_inactive_${sequence}` };
      });
      retrieveIntent.callsFake(async (id: string) => ({
        id, status: 'requires_payment_method', client_secret: id.replace('pi_', 'secret_'),
      }));
      cancelIntent.resolves({ status: 'canceled' });
    });

    it('lets an inactive account pay exactly its debt', async () => {
      await charge(1200);
      await deactivate();

      expectInactive(await post(1199));
      expectInactive(await post(1201));
      expect(createIntent).not.to.have.been.called;
      expect((await post(1200)).status).to.equal(201);
    });

    it.each([0, 1000])('refuses an inactive account with a balance of %i cents', async (balance) => {
      if (balance > 0) await fund(balance);
      await deactivate();

      for (const value of [-balance, 0, balance, 1000]) expectInactive(await post(value));
      expect(createIntent).not.to.have.been.called;
    });

    it('refuses a second payment while a deposit is open, and replays the first', async () => {
      await charge(1200);
      await deactivate();
      const first = await post(1200, 'debt');
      expect(first.status).to.equal(201);

      expectInactive(await post(1200));
      expectInactive(await post(1200, 'debt-2'));
      const again = await post(1200, 'debt');
      expect(again.status).to.equal(201);
      expect(again.body).to.deep.equal(first.body);
      expect(createIntent).to.have.been.calledOnce;
    });

    it('refuses a deposit while a payment link of the account is open', async () => {
      await charge(1200);
      await deactivate();
      const link = await Object.assign(new PaymentRequest(), {
        for: localUser, createdBy: adminUser, amount: money(1200), expiresAt: new Date(Date.now() + 86400000),
      }).save();
      const intent = await StripePaymentIntent.save({ stripeId: 'pi_open_link', amount: money(1200) } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: link.id, paymentIntentId: intent.id });

      expectInactive(await post(1200));
      expect(createIntent).not.to.have.been.called;
    });

    it('lets only one of two concurrent starts pay the debt', async () => {
      await charge(1200);
      await deactivate();
      const statuses = (await Promise.all([post(1200), post(1200)])).map((res) => res.status);
      expect(statuses.sort()).to.deep.equal([201, 409]);
      expect(await StripeDeposit.countBy({ to: { id: localUser.id } })).to.equal(1);
    });

    it('refuses to replay an unpaid deposit that would add money, but still replays a paid one', async () => {
      const first = await post(1000, 'before');
      expect(first.status).to.equal(201);
      await deactivate();
      expectInactive(await post(1000, 'before'));

      const { stripePaymentIntent } = await StripeDeposit.findOneByOrFail({ id: first.body.id });
      await StripePaymentIntentStatus.save({ stripePaymentIntent, state: State.SUCCEEDED });
      const paid = await post(1000, 'before');
      expect(paid.status).to.equal(201);
      expect(paid.body.id).to.equal(first.body.id);
    });

    it('checks the debt again after calling Stripe and cancels the intent when it changed', async () => {
      await charge(1200);
      await deactivate();
      createIntent.callsFake(async () => {
        await charge(100);
        return { id: 'pi_debt_changed', client_secret: 'secret_debt_changed' };
      });

      expectInactive(await post(1200));
      expect(cancelIntent).to.have.been.calledOnceWith('pi_debt_changed');
      expect(await StripePaymentIntent.countBy({ stripeId: 'pi_debt_changed' })).to.equal(0);
    });

    it('cancels an abandoned checkout at Stripe before it starts a new payment', async () => {
      await charge(1200);
      await deactivate();
      const abandoned = await post(1200);
      await age(abandoned.body.stripeId);

      const res = await post(1200);

      expect(res.status).to.equal(201);
      expect(res.body.id).to.not.equal(abandoned.body.id);
      expect(cancelIntent).to.have.been.calledOnceWith(abandoned.body.stripeId);
    });

    it('refuses the save when the account becomes inactive with an old checkout still payable', async () => {
      await charge(1200);
      const old = await post(1200);
      await age(old.body.stripeId);
      createIntent.onSecondCall().callsFake(async () => {
        await deactivate();
        return { id: 'pi_deactivated', client_secret: 'secret_deactivated' };
      });

      expectInactive(await post(1200));
      expect(cancelIntent).to.have.been.calledOnceWith('pi_deactivated');
      expect(await StripePaymentIntent.countBy({ stripeId: 'pi_deactivated' })).to.equal(0);
      expect(await StripeDeposit.countBy({ to: { id: localUser.id } })).to.equal(1);

      expect((await post(1200)).status).to.equal(201);
      expect(cancelIntent).to.have.been.calledTwice;
      expect(cancelIntent.secondCall.args[0]).to.equal(old.body.stripeId);
    });

    it('starts a payment when Stripe cancelled the old checkout but the webhook has not arrived', async () => {
      await charge(1200);
      await deactivate();
      const old = await post(1200);
      await age(old.body.stripeId);
      retrieveIntent.resolves({ status: 'canceled' });

      expect((await post(1200)).status).to.equal(201);
      expect(cancelIntent).not.to.have.been.called;
    });

    it('refuses a new payment when an old checkout turns out to be paid at Stripe', async () => {
      await charge(1200);
      await deactivate();
      const old = await post(1200);
      await age(old.body.stripeId);
      retrieveIntent.resolves({ status: 'succeeded' });

      expectInactive(await post(1200));
      expect(cancelIntent).not.to.have.been.called;
      expect(createIntent).to.have.been.calledOnce;
    });

    it('keeps blocking on an old deposit that is processing', async () => {
      await charge(1200);
      await deactivate();
      const old = await post(1200);
      await age(old.body.stripeId);
      const { stripePaymentIntent } = await StripeDeposit.findOneByOrFail({ id: old.body.id });
      await StripePaymentIntentStatus.save({ stripePaymentIntent, state: State.PROCESSING });

      expectInactive(await post(1200));
      expect(retrieveIntent).not.to.have.been.called;
    });

    it.each([true, false])('refuses everything while a payout request waits, with active %s', async (active) => {
      await charge(1200);
      if (!active) await deactivate();
      expect((await post(1200, 'open')).status).to.equal(201);
      const payoutRequest = await new PayoutRequestSeeder().init(localUser);

      expectPayoutOpen(await post(1200));
      expectPayoutOpen(await post(1200, 'open'));
      expectPayoutOpen(await post(2000));

      await PayoutRequestStatus.save({ payoutRequest, state: PayoutRequestState.DENIED } as PayoutRequestStatus);
      expect((await post(1200, 'open')).status).to.equal(201);
    });

    it('does not limit an active account to its debt or to one open payment', async () => {
      await charge(1200);
      expect((await post(1000)).status).to.equal(201);
      expect((await post(1200)).status).to.equal(201);
      expect((await post(2000)).status).to.equal(201);
      expect(cancelIntent).not.to.have.been.called;
    });
  });

  describe('getReservedDepositAmount', () => {
    const service = () => new StripeService(undefined, {} as Stripe);
    let sequence = 0;
    async function seed(
      value: number,
      states: State[],
      transfer?: Transfer,
      cancelledWithAPI = false,
      settlementFailedAt: Date | null = null,
    ) {
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: `pi_reserved_${sequence++}`,
        amount: money(value),
        cancelledWithAPI,
        settlementFailedAt,
        paymentIntentStatuses: states.map((state) => ({ state })),
      });
      return StripeDeposit.save({ to: localUser, stripePaymentIntent, transfer });
    }

    it('holds room for open deposits, and only for processing ones without a failure after the window', async () => {
      const credit = await Transfer.save({ toId: localUser.id, amountInclVat: money(64) });
      await seed(1, []);
      await seed(2, [State.CREATED]);
      await seed(4, [State.CREATED, State.PROCESSING]);
      await seed(8, [State.PROCESSING, State.SUCCEEDED]);
      await seed(16, [State.PROCESSING, State.FAILED]);
      await seed(32, [State.CANCELLED]);
      // Cancelled through the API, but the webhook has not arrived yet.
      await seed(256, [State.CREATED], undefined, true);
      // Paid, but settlement rolled back and is waiting for Stripe's retry or manual recovery.
      await seed(512, [State.CREATED], undefined, false, new Date());
      await seed(128, [State.CREATED, State.PROCESSING, State.CANCELLED]);
      const latest = await seed(64, [State.PROCESSING, State.SUCCEEDED], credit);

      const createdAt = latest.createdAt.getTime();
      expect(await service().getReservedDepositAmount(localUser.id, new Date(createdAt))).to.equal(1 + 2 + 4 + 8 + 16 + 512);
      expect(await service().getReservedDepositAmount(
        localUser.id, new Date(createdAt + DEPOSIT_RESERVATION_WINDOW_MS + 1000),
      )).to.equal(4 + 512);
    });

    it('ignores deposits to other users', async () => {
      await seed(1000, [State.PROCESSING]);
      expect(await service().getReservedDepositAmount(adminUser.id)).to.equal(0);
    });
  });

  describe('GET /deposits/:depositId', () => {
    const get = (id: number | string, token = userToken) => request(app)
      .get(`/stripe/deposits/${id}`).set('Authorization', `Bearer ${token}`);

    let sequence = 0;
    async function seed(states: State[], transfer?: Transfer, to = localUser) {
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: `pi_receipt_${sequence++}`,
        amount: money(amount.amount),
        paymentIntentStatuses: states.map((state) => ({ state })),
      });
      return StripeDeposit.save({ to, stripePaymentIntent, transfer });
    }

    it('requires a JWT and own Transfer read, not just organ read', async () => {
      const { id } = await seed([]);
      const sellerToken = await tokenHandler.signToken({ ...await tokenFor(localUser), roles: [SELLER_ROLE] }, 'seller');
      expect((await request(app).get(`/stripe/deposits/${id}`)).status).to.equal(401);
      expect((await get(id, sellerToken)).status).to.equal(403);
    });

    it('rejects a non-integer deposit ID with 400 INVALID_DEPOSIT_ID', async () => {
      const res = await get('not-a-number');
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_DEPOSIT_ID',
        message: 'Invalid deposit ID.',
      });
    });

    it('hides foreign deposits even from admins with all Transfer access', async () => {
      const own = await seed([]);
      const other = await seed([], undefined, adminUser);
      const missing = await get(999999);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'DEPOSIT_NOT_FOUND',
        message: 'Deposit not found.',
      });
      for (const res of [await get(other.id), await get(own.id, adminToken)]) {
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal(missing.body);
      }
      expect((await get(other.id, adminToken)).status).to.equal(200);
    });

    it.each(['1x', '1.5', '1e2', '0', '-1', '9007199254740992'])('rejects malformed ID %s', async (id) => {
      expect((await get(id)).status).to.equal(400);
    });

    it.each([
      [[], 'PENDING'],
      [[State.CREATED], 'PENDING'],
      [[State.PROCESSING, State.CREATED], 'PROCESSING'],
      [[State.FAILED, State.PROCESSING], 'FAILED'],
      [[State.PROCESSING, State.CANCELLED], 'CANCELLED'],
      [[State.CANCELLED, State.FAILED], 'CANCELLED'],
      [[State.FAILED, State.SUCCEEDED], 'PENDING'],
      [[State.SUCCEEDED, State.CANCELLED], 'PENDING'],
      [[State.SUCCEEDED, State.PROCESSING], 'PENDING'],
    ] satisfies [State[], string][])('resolves unordered history %j as %s without exposing intent data', async (states, status) => {
      const { id } = await seed(states);
      const res = await get(id);
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ id, amount, status, transferId: null });
    });

    it('only confirms a linked credit, even after newer transfers', async () => {
      const { id } = await seed([State.SUCCEEDED, State.CREATED]);
      const credit = () => Transfer.save({ toId: localUser.id, amountInclVat: money(amount.amount) });
      const transfer = await credit();
      expect((await get(id)).body).to.deep.equal({ id, amount, status: 'PENDING', transferId: null });
      await StripeDeposit.update(id, { transfer });
      for (let i = 0; i < 5; i++) await credit();
      const res = await get(id);
      expect(res.body).to.deep.equal({ id, amount, status: 'POSTED', transferId: transfer.id });
      expect(specification.validateModel('StripeDepositReceiptResponse', res.body, false, true).valid).to.be.true;
    });

    it('counts repeated success as one outcome when the credit matches', async () => {
      const transfer = await Transfer.save({ toId: localUser.id, amountInclVat: money(amount.amount) });
      const { id } = await seed([State.SUCCEEDED], transfer);
      const deposit = await StripeService.getOwnStripeDeposit(id, localUser.id);
      // Synchronized test schemas enforce uniqueness, but migrated databases may contain duplicates.
      const events = deposit.stripePaymentIntent.paymentIntentStatuses;
      events.push(events[0]);
      expect(StripeService.asStripeDepositReceiptResponse(deposit)).to.deep.equal({
        id, amount, status: 'POSTED', transferId: transfer.id,
      });
    });

    it('does not expose or confirm a mismatched transfer', async () => {
      for (const fields of [
        { toId: adminUser.id }, { amountInclVat: money(amount.amount - 1) }, { fromId: localUser.id },
      ]) {
        const transfer = await Transfer.save({ toId: localUser.id, amountInclVat: money(amount.amount), ...fields });
        const { id } = await seed([State.SUCCEEDED], transfer);
        expect((await get(id)).body).to.deep.equal({ id, amount, status: 'PENDING', transferId: null });
      }
    });

    it('confirms a success after a failed attempt on the same intent', async () => {
      const transfer = await Transfer.save({ toId: localUser.id, amountInclVat: money(amount.amount) });
      const { id } = await seed([State.SUCCEEDED, State.FAILED], transfer);
      expect((await get(id)).body).to.deep.equal({ id, amount, status: 'POSTED', transferId: transfer.id });
    });

    it.each([
      { states: [] }, { states: [State.PROCESSING] }, { states: [State.FAILED] },
      { states: [State.CANCELLED, State.FAILED] }, { states: [State.CANCELLED, State.SUCCEEDED] },
    ])('requires unambiguous success even with a matching credit: %j', async ({ states }) => {
      const transfer = await Transfer.save({ toId: localUser.id, amountInclVat: money(amount.amount) });
      const { id } = await seed(states, transfer);
      expect((await get(id)).body).to.deep.equal({ id, amount, status: 'PENDING', transferId: null });
    });
  });
});
