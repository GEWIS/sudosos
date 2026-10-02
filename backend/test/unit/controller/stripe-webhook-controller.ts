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

import Stripe from 'stripe';
import sinon from 'sinon';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import StripeWebhookController from '../../../src/controller/stripe-webhook-controller';
import { STRIPE_API_VERSION } from '../../../src/service/stripe-service';
import { extractRawBody } from '../../../src/helpers/raw-body';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import Transfer from '../../../src/entity/transactions/transfer';
import User from '../../../src/entity/user/user';
import { DepositSeeder, UserSeeder } from '../../seed';
import StripeWebhookService from '../../../src/service/stripe-webhook-service';
import Config from '../../../src/config';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';

const { expect, request } = chai;

describe('StripeWebhookController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: StripeWebhookController,
    stripeDeposits: StripeDeposit[],
    stripe: Stripe;
    payload: any;
  };

  const stubs: sinon.SinonStub[] = [];

  function getSignatureHeader(payload: any) {
    return ctx.stripe.webhooks.generateTestHeaderString({
      payload: JSON.stringify(payload),
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
  }

  beforeAll(async () => {
    const serviceName = 'sudosos-stripe-webhook-test-suite';
    vi.stubEnv('NAME', serviceName);
    vi.stubEnv('STRIPE_PRIVATE_KEY', 'sk_test_webhook');
    vi.stubEnv('STRIPE_PUBLIC_KEY', 'pk_test_webhook');
    vi.stubEnv('STRIPE_RETURN_URL', 'https://example.test/');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');

    const connection = await Database.initialize();
    await truncateAllTables(connection);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);
    const roleManager = await new RoleManager().initialize();

    const users = await new UserSeeder().seed();
    const { stripeDeposits } = await new DepositSeeder().seed(users);

    const controller = new StripeWebhookController({ specification, roleManager });
    app.use(json({
      verify: extractRawBody,
    }));
    app.use('/stripe', controller.getRouter());

    const stripe = new Stripe(process.env.STRIPE_PRIVATE_KEY, {
      apiVersion: STRIPE_API_VERSION,
    });

    const payload = {
      data: {
        object: {
          id: stripeDeposits[0].stripePaymentIntent.stripeId,
          metadata: {
            service: serviceName,
            user_id: stripeDeposits[0].to.id,
          } as any,
        } as Stripe.PaymentIntent,
      },
      type: 'payment_intent.succeeded',
    };

    ctx = {
      connection,
      app,
      specification,
      controller,
      stripeDeposits,
      stripe,
      payload,
    };
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  describe('GET /public', () => {
    it('should return 200 with public key', async () => {
      const oldPublicKey = process.env.STRIPE_PUBLIC_KEY;
      const oldReturnUrl = process.env.STRIPE_RETURN_URL;

      process.env.STRIPE_PUBLIC_KEY = 'STRIPE_Public_Key_Geef_Geld';
      process.env.STRIPE_RETURN_URL = 'https://wie.dit.leest.trekteenbak.nl';

      const res = await request(ctx.app)
        .get('/stripe/public');
      expect(res.status).to.equal(200);

      const validation = ctx.specification.validateModel('StripePublicKeyResponse', res.body, false, true);
      expect(validation.valid).to.equal(true);
      expect(res.body).to.deep.equal({
        publicKey: Config.get().stripe.publicKey,
        returnUrl: Config.get().stripe.returnUrl,
        minTopupAmount: Config.get().stripe.minTopupAmount,
        maxBalanceAmount: Config.get().stripe.maxBalanceAmount,
      });

      // Cleanup
      process.env.STRIPE_PUBLIC_KEY = oldPublicKey;
      process.env.STRIPE_RETURN_URL = oldReturnUrl;
    });
  });

  describe('POST /webhook', () => {
    it('should return 400 when sending no body', async () => {
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .send({});

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_WEBHOOK_SIGNATURE');
      expect(res.body.message).to.be.a('string');
    });
    it('should return 400 when sending no header', async () => {
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .send(ctx.payload);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_WEBHOOK_SIGNATURE');
      expect(res.body.message).to.be.a('string');
    });
    it('should return 204 when sending correct request', async () => {
      const handleWebhookEventStub = sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent').resolves();
      stubs.push(handleWebhookEventStub);

      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(ctx.payload))
        .send(ctx.payload);
      expect(res.status).to.equal(204);

      expect(handleWebhookEventStub).to.have.been.calledOnce;
    });
    function deliverSuccess(deposit: StripeDeposit) {
      const payload = {
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: deposit.stripePaymentIntent.stripeId,
            metadata: { service: process.env.NAME, userId: String(deposit.to.id) },
          },
        },
      };
      return request(ctx.app).post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload)).send(payload);
    }

    it('credits a success after FAILED on the same intent exactly once', async () => {
      const deposit = ctx.stripeDeposits.find((d) => !d.transfer && d.stripePaymentIntent.paymentIntentStatuses
        .some((s) => s.state === StripePaymentIntentState.FAILED));
      const before = await Transfer.count();
      expect((await deliverSuccess(deposit)).status).to.equal(204);
      expect((await deliverSuccess(deposit)).status).to.equal(204);
      const settled = await StripeDeposit.findOneOrFail({ where: { id: deposit.id }, relations: { transfer: true } });
      expect(settled.transfer.toId).to.equal(deposit.to.id);
      expect(settled.transfer.amountInclVat.getAmount()).to.equal(deposit.stripePaymentIntent.amount.getAmount());
      expect(settled.stripePaymentIntent.paymentIntentStatuses.map((s) => s.state)).to.include(StripePaymentIntentState.SUCCEEDED);
      expect(await Transfer.count()).to.equal(before + 1);
    });
    it('acknowledges a success after CANCELLED without crediting the deposit', async () => {
      const deposit = ctx.stripeDeposits.find((d) => !d.transfer && d.stripePaymentIntent.paymentIntentStatuses
        .some((s) => s.state === StripePaymentIntentState.CANCELLED));
      expect((await deliverSuccess(deposit)).status).to.equal(204);
      const unchanged = await StripeDeposit.findOneOrFail({ where: { id: deposit.id }, relations: { transfer: true } });
      expect(unchanged.transfer).to.be.null;
      expect(unchanged.stripePaymentIntent.paymentIntentStatuses.map((s) => s.state)).not.to.include(StripePaymentIntentState.SUCCEEDED);
    });
    it('credits a success recorded before its deposit link exactly once on replay', async () => {
      const { stripePaymentIntent: sample, to } = ctx.stripeDeposits[0];
      const stripePaymentIntent = await StripePaymentIntent.save({ stripeId: 'pi_prelink', amount: sample.amount });
      // Older versions exposed this intent before saving its deposit. Their
      // 204 response for a standalone intent precedes the asynchronous commit.
      await new StripeWebhookService().createNewPaymentIntentStatus(stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
      const deposit = await StripeDeposit.save({ stripePaymentIntent, to });
      const before = await Transfer.count();
      expect((await deliverSuccess(deposit)).status).to.equal(204);
      expect((await deliverSuccess(deposit)).status).to.equal(204);
      const settled = await StripeDeposit.findOneOrFail({ where: { id: deposit.id }, relations: { transfer: true } });
      expect(settled.transfer.toId).to.equal(to.id);
      expect(settled.transfer.amountInclVat.getAmount()).to.equal(sample.amount.getAmount());
      expect(settled.stripePaymentIntent.paymentIntentStatuses.map((status) => status.state)).to.deep.equal([StripePaymentIntentState.SUCCEEDED]);
      expect(await Transfer.count()).to.equal(before + 1);

      // Before atomic settlement, a credit could also survive without a link.
      await StripeDeposit.update(deposit.id, { transfer: null });
      expect((await deliverSuccess(deposit)).status).to.equal(500);
      expect(await Transfer.count()).to.equal(before + 1);
    });
    it.each([
      { hook: 'beforeInsert', target: Transfer, index: 0 },
      { hook: 'beforeUpdate', target: StripeDeposit, index: 1 },
      { hook: 'beforeTransactionCommit', target: undefined, index: 2 },
    ])('rolls back a $hook failure and credits exactly once on retry', async ({ target, hook, index }) => {
      const pending = ctx.stripeDeposits.filter((d) => !d.transfer && d.stripePaymentIntent.paymentIntentStatuses.length === 2);
      const deposit = pending[index];
      const { stripePaymentIntent: intent, to } = deposit;
      await User.update(to.id, { inactiveNotificationSend: true });
      const reload = () => StripeDeposit.findOneOrFail({ where: { id: deposit.id }, relations: { transfer: true } });
      const transfersBefore = await Transfer.count();

      // Fail the transfer insert, deposit link or commit after TransferService resets the user flag.
      const fail = sinon.stub().throws(new Error('Transient database failure'));
      const subscriber: EntitySubscriberInterface = { listenTo: () => target, [hook]: fail };
      ctx.connection.subscribers.push(subscriber);
      try {
        expect((await deliverSuccess(deposit)).status).to.equal(500);
        expect(fail).to.have.been.calledOnce;
      } finally {
        ctx.connection.subscribers.splice(ctx.connection.subscribers.indexOf(subscriber), 1);
      }

      const rolledBack = await reload();
      expect(rolledBack.stripePaymentIntent.paymentIntentStatuses.map((s) => s.state))
        .to.have.members([StripePaymentIntentState.CREATED, StripePaymentIntentState.PROCESSING]);
      expect(rolledBack.transfer).to.be.null;
      expect(rolledBack.to.inactiveNotificationSend).to.be.true;
      expect(await Transfer.count()).to.equal(transfersBefore);

      expect((await deliverSuccess(deposit)).status).to.equal(204);
      const settled = await reload();
      expect(settled.transfer.toId).to.equal(to.id);
      expect(settled.transfer.amountInclVat.getAmount()).to.equal(intent.amount.getAmount());
      expect(settled.to.inactiveNotificationSend).to.be.false;
      expect(settled.stripePaymentIntent.paymentIntentStatuses.map((s) => s.state))
        .to.have.members([StripePaymentIntentState.CREATED, StripePaymentIntentState.PROCESSING, StripePaymentIntentState.SUCCEEDED]);

      expect((await deliverSuccess(deposit)).status).to.equal(204);
      expect((await reload()).transfer.id).to.equal(settled.transfer.id);
      expect(await Transfer.count()).to.equal(transfersBefore + 1);
    });
    it('keeps a credit when an overlapping delivery rolls back', async () => {
      const { stripePaymentIntent: sample, to } = ctx.stripeDeposits[0];
      const createDeposit = async (stripeId: string) => {
        const stripePaymentIntent = await StripePaymentIntent.save({ stripeId, amount: sample.amount });
        return StripeDeposit.save({ stripePaymentIntent, to });
      };
      const failing = await createDeposit('pi_overlap_failing');
      const succeeding = await createDeposit('pi_overlap_succeeding');

      // Hold the first delivery inside its transaction until the second has
      // answered, then fail it. On SQLite both share one connection, so an
      // unserialized second delivery commits only a savepoint of the first.
      // When the second is correctly queued it cannot answer, so the wait ends
      // after a delay instead.
      let secondAnswered: () => void;
      const answered = new Promise<void>((resolve) => { secondAnswered = resolve; });
      const handle = StripeWebhookService.prototype.handleWebhookEvent;
      stubs.push(sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent')
        .callsFake(async function (this: StripeWebhookService, event, intent) {
          await handle.call(this, event, intent);
          if (intent.id !== failing.stripePaymentIntent.id) return;
          await Promise.race([answered, new Promise((resolve) => setTimeout(resolve, 500))]);
          throw new Error('Transient database failure');
        }));

      const first = deliverSuccess(failing).then((res) => res);
      const second = deliverSuccess(succeeding).then((res) => { secondAnswered(); return res; });
      const [firstRes, secondRes] = await Promise.all([first, second]);

      expect(firstRes.status).to.equal(500);
      expect(secondRes.status).to.equal(204);
      const reload = (deposit: StripeDeposit) => StripeDeposit.findOneOrFail({
        where: { id: deposit.id }, relations: { transfer: true },
      });
      expect((await reload(failing)).transfer).to.be.null;
      const credited = await reload(succeeding);
      expect(credited.transfer?.toId).to.equal(to.id);
      expect(credited.stripePaymentIntent.paymentIntentStatuses.map((s) => s.state))
        .to.deep.equal([StripePaymentIntentState.SUCCEEDED]);
    });
    it('should return 400 when using unknown payment intent', async () => {
      const payload = {
        ...ctx.payload,
        data: {
          object: {
            ...ctx.payload.data.object,
            id: 'Yeeeee',
          },
        },
      };
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload))
        .send(payload);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'PAYMENT_INTENT_NOT_FOUND',
        message: 'PaymentIntent with ID "Yeeeee" not found.',
      });
    });
    it('should return 204 if not for SudoSOS service', async () => {
      const handleWebhookEventStub = sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent').resolves();
      stubs.push(handleWebhookEventStub);

      const payload = {
        ...ctx.payload,
        data: {
          object: {
            ...ctx.payload.data.object,
            metadata: {
              service: 'definitely-not-sudosos',
            },
          },
        },
      };
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload))
        .send(payload);
      expect(res.status).to.equal(204);

      expect(handleWebhookEventStub).to.not.have.been.called;
    });
    it('should return 204 if no service given', async () => {
      const handleWebhookEventStub = sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent').resolves();
      stubs.push(handleWebhookEventStub);

      const payload = {
        ...ctx.payload,
        data: {
          object: {
            ...ctx.payload.data.object,
            metadata: {},
          },
        },
      };
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload))
        .send(payload);
      expect(res.status).to.equal(204);

      expect(handleWebhookEventStub).to.not.have.been.called;
    });
    it('should return 204 if not listening for event', async () => {
      const handleWebhookEventStub = sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent').resolves();
      stubs.push(handleWebhookEventStub);

      const payload = {
        ...ctx.payload,
        type: 'nothing.just.testing',
      };
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload))
        .send(payload);
      expect(res.status).to.equal(204);

      expect(handleWebhookEventStub).to.not.have.been.called;
    });
    it('should handle a failed reader action for a known payment intent without service metadata', async () => {
      const handleWebhookEventStub = sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent').resolves();
      stubs.push(handleWebhookEventStub);

      const payload = {
        type: 'terminal.reader.action_failed',
        data: {
          object: {
            id: 'tmr_test',
            object: 'terminal.reader',
            action: {
              type: 'process_payment_intent',
              status: 'failed',
              failure_code: 'card_declined',
              process_payment_intent: { payment_intent: ctx.stripeDeposits[0].stripePaymentIntent.stripeId },
            },
          },
        },
      };
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload))
        .send(payload);
      expect(res.status).to.equal(204);

      // Race condition (by design), because the webhook event is and should be handled asynchronously
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(handleWebhookEventStub).to.have.been.calledOnce;
    });
    it('should return 204 for a failed reader action of an unknown payment intent', async () => {
      const handleWebhookEventStub = sinon.stub(StripeWebhookService.prototype, 'handleWebhookEvent').resolves();
      stubs.push(handleWebhookEventStub);

      const payload = {
        type: 'terminal.reader.action_failed',
        data: {
          object: {
            id: 'tmr_test',
            object: 'terminal.reader',
            action: {
              type: 'process_payment_intent',
              status: 'failed',
              failure_code: 'card_declined',
              process_payment_intent: { payment_intent: 'pi_of_another_service' },
            },
          },
        },
      };
      const res = await request(ctx.app)
        .post('/stripe/webhook')
        .set('stripe-signature', getSignatureHeader(payload))
        .send(payload);
      expect(res.status).to.equal(204);

      // Race condition (by design), because the webhook event is and should be handled asynchronously
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(handleWebhookEventStub).to.not.have.been.called;
    });
  });

  describe('GET /stripe/public', () => {
    it('should return 200 while maintenance mode is enabled', async () => {
      ServerSettingsStore.deleteInstance();
      const store = ServerSettingsStore.getInstance();
      await store.initialize();
      const previous = await store.getSettingFromDatabase('maintenanceMode');
      try {
        await store.setSetting('maintenanceMode', true);
        const res = await request(ctx.app).get('/stripe/public');
        expect(res.status).to.equal(200);
        expect(res.body.publicKey).to.equal(Config.get().stripe.publicKey);
        expect(res.body.minTopupAmount).to.equal(Config.get().stripe.minTopupAmount);
        expect(res.body.maxBalanceAmount).to.equal(Config.get().stripe.maxBalanceAmount);
      } finally {
        await store.setSetting('maintenanceMode', previous);
        ServerSettingsStore.deleteInstance();
      }
    });
  });
});
