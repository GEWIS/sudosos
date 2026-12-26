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
import { json } from 'body-parser';
import chai from 'chai';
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
import { StripePaymentIntentState as State } from '../../../src/entity/stripe/stripe-payment-intent-status';
import Transfer from '../../../src/entity/transactions/transfer';
import { SELLER_ROLE } from '../../../src/rbac/default-roles';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { StripePaymentIntentResponse } from '../../../src/controller/response/stripe-response';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import StripeService, { StripeFactory } from '../../../src/service/stripe-service';
import { ensureProductionRoles, signTokenFor, tokenFor } from '../../helpers/user-factory';

const { expect, request } = chai;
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

    sinon.stub(StripeFactory, 'create').returns({ paymentIntents: { create: createIntent } } as unknown as Stripe);
    const controller = new StripeController({ specification, roleManager });
    app.use(json());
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

  describe('POST /deposit', () => {
    const post = (body: object) => request(app).post('/stripe/deposit')
      .set('Authorization', `Bearer ${userToken}`).send(body);

    beforeEach(() => {
      createIntent.reset();
      createIntent.resolves({ id: 'pi_test', client_secret: 'secret_test' });
    });

    it('creates an intent for the JWT user and returns its secret and deposit ID', async () => {
      const res = await post({ amount });
      expect(res.status).to.equal(200);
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
      } finally {
        connection.subscribers.splice(connection.subscribers.indexOf(subscriber), 1);
      }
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
      [-1, 'AMOUNT_TOO_LOW', 'Top-up amount is too low'],
      [0, 'AMOUNT_TOO_LOW', 'Top-up amount is too low'],
      [999, 'AMOUNT_TOO_LOW', 'Top-up amount is too low'],
      [15001, 'AMOUNT_TOO_HIGH', 'Top-up amount is too high'],
    ] as const)('returns a typed limit error for %i cents', async (value, code, error) => {
      const res = await post({ amount: money(value).toObject() });
      expect(res.status).to.equal(422);
      expect(res.body).to.deep.equal({ code, error });
      expect(specification.validateModel('StripeDepositLimitResponse', res.body, false, true).valid).to.be.true;
      expect(createIntent).not.to.have.been.called;
    });

    it('requires authentication and deposit creation permission', async () => {
      expect((await request(app).post('/stripe/deposit').send({ amount })).status).to.equal(401);
      const res = await request(app).post('/stripe/deposit').set('Authorization', `Bearer ${adminToken}`).send({ amount });
      expect(res.status).to.equal(403);
      expect(createIntent).not.to.have.been.called;
    });

    it('accepts exact debt below the minimum', async () => {
      await Transfer.save({ fromId: localUser.id, amountInclVat: money(833) });
      createIntent.resolves({ id: 'pi_debt', client_secret: 'secret_test' });
      expect((await post({ amount: money(832).toObject() })).status).to.equal(422);
      expect((await post({ amount: money(833).toObject() })).status).to.equal(200);
      expect(createIntent).to.have.been.calledOnce;
    });

    it.each([null, '', '   '])('fails without persisting an unusable intent for secret %j', async (secret) => {
      createIntent.resolves({ id: 'pi_missing', client_secret: secret });
      const res = await post({ amount });
      expect(res.status).to.equal(500);
      expect(await StripePaymentIntent.existsBy({ stripeId: 'pi_missing' })).to.be.false;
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

    it('hides foreign deposits even from admins with all Transfer access', async () => {
      const own = await seed([]);
      const other = await seed([], undefined, adminUser);
      const missing = await get(999999);
      expect(missing.status).to.equal(404);
      for (const res of [await get(other.id), await get(own.id, adminToken)]) {
        expect(res.status).to.equal(404);
        expect(res.text).to.equal(missing.text);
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
      [[State.FAILED, State.CANCELLED], 'PENDING'],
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

    it.each([
      { states: [] }, { states: [State.PROCESSING] }, { states: [State.FAILED] },
      { states: [State.SUCCEEDED, State.FAILED] }, { states: [State.CANCELLED, State.SUCCEEDED] },
    ])('requires unambiguous success even with a matching credit: %j', async ({ states }) => {
      const transfer = await Transfer.save({ toId: localUser.id, amountInclVat: money(amount.amount) });
      const { id } = await seed(states, transfer);
      expect((await get(id)).body).to.deep.equal({ id, amount, status: 'PENDING', transferId: null });
    });
  });
});
