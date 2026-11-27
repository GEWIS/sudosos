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

import fs from 'fs';
import { DataSource, EntityManager, In } from 'typeorm';
import sinon from 'sinon';
import log4js from 'log4js';
import Stripe from 'stripe';
import { expect } from 'chai';
import Config from '../../../src/config';
import { STRIPE_API_VERSION } from '../../../src/service/stripe-service';
import TabService, {
  TabStateError, TerminalNotFoundError, TerminalUnavailableError,
} from '../../../src/service/tab-service';
import TransactionService, {
  LockedTabTransactionError,
  TerminalPaidTransactionError,
} from '../../../src/service/transaction-service';
import BalanceService from '../../../src/service/balance-service';
import InvoiceService from '../../../src/service/invoice-service';
import StripeWebhookService from '../../../src/service/stripe-webhook-service';
import TransferService, { TransferCategory } from '../../../src/service/transfer-service';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import { AppDataSource } from '../../../src/database/database';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import TabReceiptPdfService from '../../../src/service/pdf/tab-receipt-pdf-service';
import Tab, { TabStatus } from '../../../src/entity/tab/tab';
import TabPaymentAttempt from '../../../src/entity/tab/tab-payment-attempt';
import User, { UserType } from '../../../src/entity/user/user';
import InvoiceUser from '../../../src/entity/user/invoice-user';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import Transaction from '../../../src/entity/transactions/transaction';
import Balance from '../../../src/entity/transactions/balance';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import Product from '../../../src/entity/product/product';
import Mailer from '../../../src/mailer';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import { TAB_RECEIPT_PDF_LOCATION } from '../../../src/files/storage';
import { defaultBefore, finishTestDB } from '../../helpers/test-helpers';
import { TerminalPaymentSeeder } from '../../seed';
import WebSocketService from '../../../src/service/websocket-service';

const FAKE_PAYMENT_INTENT = 'fake_tab_payment_intent_do_not_use';
const FAKE_READER_ID = 'fake_tab_reader_id_do_not_use';

/** Row locks and concurrent transactions only behave like production on MariaDB/MySQL. */
const ON_MARIADB = ['mariadb', 'mysql'].includes(process.env.TYPEORM_CONNECTION ?? '');

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function expectRejection(promise: Promise<unknown>, errorClass: new (...args: any[]) => Error) {
  let error: unknown;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  expect(error).to.be.instanceOf(errorClass);
}

describe('TabService', () => {
  let ctx: {
    connection: DataSource;
    admin: User;
    buildRequest: (fromId: number) => TransactionRequest;
    price: number;
    setPosLogin: (useAuthentication: boolean) => Promise<unknown>;
  };

  let originalStripeKey: string | undefined;
  let processIntentStub: sinon.SinonStub;
  let cancelActionStub: sinon.SinonStub;
  let cancelIntentStub: sinon.SinonStub;
  let listReadersStub: sinon.SinonStub;
  let retrieveReaderStub: sinon.SinonStub;
  let intentCounter = 0;

  /** Make the reader report that it is processing the given payment intent. */
  function readerProcesses(paymentIntent: string | undefined) {
    retrieveReaderStub.resolves({
      id: FAKE_READER_ID,
      action: paymentIntent ? { type: 'process_payment_intent', process_payment_intent: { payment_intent: paymentIntent } } : null,
    } as any);
  }

  beforeAll(async () => {
    originalStripeKey = process.env.STRIPE_PRIVATE_KEY;
    process.env.STRIPE_PRIVATE_KEY = process.env.STRIPE_PRIVATE_KEY || 'sk_test_dummy';
    Config.reset();

    const { connection } = await defaultBefore();

    const admin = await User.save({
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: false,
    } as User);

    const { catalogue } = await new TerminalPaymentSeeder().seed([admin]);
    const { products, containers, pointOfSale } = catalogue!;
    const product = products.grimbergenRevision;
    const price = product.priceInclVat.toObject();

    const buildRequest = (fromId: number): TransactionRequest => ({
      from: fromId,
      createdBy: admin.id,
      pointOfSale: { id: pointOfSale.bar.id, revision: pointOfSale.barRevision.revision },
      subTransactions: [{
        to: containers.alcoholic.owner.id,
        container: { id: containers.alcoholic.id, revision: containers.alcoholicRevision.revision },
        subTransactionRows: [{
          product: { id: product.product.id, revision: product.revision },
          amount: 1,
          totalPriceInclVat: price,
        }],
        totalPriceInclVat: price,
      }],
      totalPriceInclVat: price,
    });

    // Tabs only exist at a borrel-mode point of sale: one where people do not log in.
    const setPosLogin = (useAuthentication: boolean) => PointOfSaleRevision.update(
      { pointOfSaleId: pointOfSale.bar.id, revision: pointOfSale.barRevision.revision },
      { useAuthentication },
    );
    await setPosLogin(false);

    ctx = { connection, admin, buildRequest, price: product.priceInclVat.getAmount(), setPosLogin };
  });

  afterAll(async () => {
    if (originalStripeKey === undefined) {
      delete process.env.STRIPE_PRIVATE_KEY;
    } else {
      process.env.STRIPE_PRIVATE_KEY = originalStripeKey;
    }
    Config.reset();
    await finishTestDB(ctx.connection);
  });

  beforeEach(() => {
    const sampleStripe = new Stripe('sk_test_dummy', { apiVersion: STRIPE_API_VERSION });
    sinon.stub(Object.getPrototypeOf(sampleStripe.paymentIntents), 'create')
      .callsFake(async () => ({ id: `${FAKE_PAYMENT_INTENT}_${intentCounter++}`, client_secret: null }));
    cancelIntentStub = sinon.stub(Object.getPrototypeOf(sampleStripe.paymentIntents), 'cancel')
      .resolves({ status: 'canceled' } as any);
    listReadersStub = sinon.stub(Object.getPrototypeOf(sampleStripe.terminal.readers), 'list')
      .resolves({ data: [{ id: FAKE_READER_ID, label: 'Bar', status: 'online' }] } as any);
    processIntentStub = sinon.stub(Object.getPrototypeOf(sampleStripe.terminal.readers), 'processPaymentIntent')
      .resolves({ id: FAKE_READER_ID } as any);
    cancelActionStub = sinon.stub(Object.getPrototypeOf(sampleStripe.terminal.readers), 'cancelAction')
      .resolves({ id: FAKE_READER_ID } as any);
    // By default the reader is processing the payment intent created last.
    retrieveReaderStub = sinon.stub(Object.getPrototypeOf(sampleStripe.terminal.readers), 'retrieve')
      .callsFake(async () => ({
        id: FAKE_READER_ID,
        action: {
          type: 'process_payment_intent',
          process_payment_intent: { payment_intent: `${FAKE_PAYMENT_INTENT}_${intentCounter - 1}` },
        },
      }) as any);
  });

  afterEach(() => {
    sinon.restore();
  });

  async function openTab(name = 'Borrel group'): Promise<Tab> {
    return new TabService().createTab({
      name, contactName: 'Contact Person', contactEmail: 'contact@example.com', ofAge: true,
    }, ctx.admin);
  }

  async function sell(tab: Tab): Promise<Transaction> {
    const service = new TransactionService();
    const req = ctx.buildRequest(tab.user.id);
    const { valid, context } = await service.verifyTransaction(req);
    expect(valid).to.be.true;
    return service.createTransaction(req, context!);
  }

  /** Start paying the tab and have the reader collect, like the controller does. */
  async function pay(tab: Tab): Promise<StripePaymentIntent> {
    const service = new TabService();
    await service.startPayment(tab.id, FAKE_READER_ID);
    await service.collectOnTerminal(tab.id);
    // eslint-disable-next-line @typescript-eslint/no-use-before-define
    return latestIntent(tab);
  }

  async function latestIntent(tab: Tab): Promise<StripePaymentIntent> {
    const attempt = await TabPaymentAttempt.findOne({
      where: { tabId: tab.id }, relations: { paymentIntent: true }, order: { paymentIntentId: 'DESC' },
    });
    return attempt!.paymentIntent;
  }

  describe('createTab', () => {
    it('should open a tab backed by a TAB user that can go into debt', async () => {
      const tab = await openTab();
      expect(tab.status).to.equal(TabStatus.OPEN);
      expect(tab.user.type).to.equal(UserType.TAB);
      expect(tab.user.canGoIntoDebt).to.be.true;
      expect(tab.user.email).to.equal('');
      expect((await new TabService().getOutstanding(tab)).getAmount()).to.equal(0);
    });
  });

  describe('selling', () => {
    it('should not suggest a tab account as a recently charged user', async () => {
      const tab = await openTab();
      await sell(tab);
      // Make the point of sale of that sale one where people log in, which is
      // what the recently-charged suggestions are built from.
      await ctx.setPosLogin(true);
      try {
        const users = await new TransactionService().getRecentlyChargedUsers(ctx.admin.id);
        expect(users.map((u) => u.id)).to.not.include(tab.user.id);
      } finally {
        await ctx.setPosLogin(false);
      }
    });

    it('should not sell to a tab with a revision of the point of sale that is no longer current', async () => {
      const tab = await openTab();
      const req = ctx.buildRequest(tab.user.id);
      await PointOfSale.update(req.pointOfSale.id, { currentRevision: req.pointOfSale.revision + 1 });
      try {
        const { valid } = await new TransactionService().verifyTransaction(req);
        expect(valid).to.be.false;
      } finally {
        await PointOfSale.update(req.pointOfSale.id, { currentRevision: req.pointOfSale.revision });
      }
    });

    it('should not sell to a tab at a point of sale where people log in', async () => {
      const tab = await openTab();
      await ctx.setPosLogin(true);
      try {
        const { valid } = await new TransactionService().verifyTransaction(ctx.buildRequest(tab.user.id));
        expect(valid).to.be.false;
      } finally {
        await ctx.setPosLogin(false);
      }
    });
  });

  describe('payment', () => {
    it('should lock the tab while paying and reopen it when Stripe cancels', async () => {
      const tab = await openTab();
      const transaction = await sell(tab);
      await sell(tab);
      const service = new TabService();
      const outstanding = await service.getOutstanding(tab);
      expect(outstanding.getAmount()).to.equal(2 * ctx.price);

      const locked = await service.startPayment(tab.id, FAKE_READER_ID);
      expect(locked.status).to.equal(TabStatus.LOCKED);
      // The reader is only told to collect once the payment is recorded.
      expect(processIntentStub.called).to.be.false;
      await service.collectOnTerminal(tab.id);
      expect(processIntentStub.calledOnce).to.be.true;
      const intent = await latestIntent(tab);
      expect(intent.amount.getAmount()).to.equal(outstanding.getAmount());

      // The ledger is frozen while the reader collects.
      await expectRejection(
        new TransactionService().verifyTransaction(ctx.buildRequest(tab.user.id)),
        LockedTabTransactionError,
      );
      await expectRejection(new TransactionService().deleteTransaction(transaction.id), LockedTabTransactionError);

      await service.reopenAfterStripe(intent);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
    });

    it('should cancel the reader action and intent when SudoSOS cancels', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await pay(tab);

      const reopened = await service.cancelPayment(tab.id);
      expect(reopened.status).to.equal(TabStatus.OPEN);
      expect(cancelActionStub.calledOnceWith(FAKE_READER_ID)).to.be.true;
      expect((await latestIntent(tab)).cancelledWithAPI).to.be.true;
    });

    it('should not start a payment for a tab without purchases', async () => {
      const tab = await openTab();
      await expectRejection(new TabService().startPayment(tab.id, FAKE_READER_ID), TabStateError);
    });

    it('should not start a payment when the outstanding amount is below the Stripe minimum', async () => {
      const tab = await openTab();
      await new TransferService().createTransfer({
        fromId: tab.user.id,
        toId: undefined,
        amount: { amount: 30, precision: 2, currency: 'EUR' },
        description: 'Below Stripe minimum',
      });
      expect((await new TabService().getOutstanding(tab)).getAmount()).to.equal(30);
      await expectRejection(new TabService().startPayment(tab.id, FAKE_READER_ID), TabStateError);
      expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.OPEN);

      // Once the tab reaches €0.50, starting a payment succeeds.
      await new TransferService().createTransfer({
        fromId: tab.user.id,
        toId: undefined,
        amount: { amount: 20, precision: 2, currency: 'EUR' },
        description: 'Reaches Stripe minimum',
      });
      const locked = await new TabService().startPayment(tab.id, FAKE_READER_ID);
      expect(locked.status).to.equal(TabStatus.LOCKED);
    });

    it('should treat the transactions on a paid tab as paid by card terminal', async () => {
      const tab = await openTab();
      const transaction = await sell(tab);
      const other = await sell(await openTab());
      const intent = await pay(tab);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);

      const transactionService = new TransactionService();
      expect(await transactionService.isPaidByTerminal(transaction.id)).to.be.true;
      expect(await transactionService.isPaidByTerminal(other.id)).to.be.false;
      const [records] = await transactionService.getTransactions({});
      expect(records.find((t) => t.id === transaction.id)!.paidByTerminal).to.be.true;
      expect(records.find((t) => t.id === other.id)!.paidByTerminal).to.be.false;

      await expectRejection(
        transactionService.updateTransaction(transaction.id, ctx.buildRequest(tab.user.id)),
        TerminalPaidTransactionError,
      );
      await expectRejection(transactionService.deleteTransaction(transaction.id), TerminalPaidTransactionError);
      expect(await Transaction.findOne({ where: { id: transaction.id } })).to.not.be.null;
    });

    it('should settle the tab and email the receipt when the payment succeeds', async () => {
      const tab = await openTab();
      await sell(tab);
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);

      // The real webhook path: the deposit handling credits the tab user,
      // then the tab is settled with that same transfer.
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const paid = (await service.getTab(tab.id))!;
      expect(paid.status).to.equal(TabStatus.PAID);
      expect(paid.lockedAt).to.be.null;
      expect(paid.transfer!.amountInclVat.getAmount()).to.equal(intent.amount.getAmount());

      // Booked as a Stripe deposit, not as a manual creation.
      const transferService = new TransferService();
      const [deposits] = await transferService.getTransfers({ category: TransferCategory.DEPOSIT });
      expect(deposits.map((t) => t.id)).to.include(paid.transfer!.id);
      const [manual] = await transferService.getTransfers({ category: TransferCategory.MANUAL_CREATION });
      expect(manual.map((t) => t.id)).to.not.include(paid.transfer!.id);
      const balance = await new BalanceService().getBalance(tab.user.id);
      expect(balance.amount.amount).to.equal(0);
      const user = await User.findOne({ where: { id: tab.user.id } });
      expect(user!.active).to.be.false;

      // A second settlement of the same tab leaves it as it is.
      expect(await service.settlePaidIntent(intent)).to.be.null;
      expect((await service.getTab(tab.id))!.transfer!.id).to.equal(paid.transfer!.id);

      fs.mkdirSync(TAB_RECEIPT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const sendStub = sinon.stub().resolves();
      sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as any);

      await service.sendReceipt((await service.getTab(tab.id))!);
      expect(sendStub.calledOnce).to.be.true;
      const [recipient, , , options] = sendStub.firstCall.args;
      expect(recipient.email).to.equal('contact@example.com');
      expect(recipient.firstName).to.equal('Contact Person');
      expect(options.attachments[0].content).to.equal(Buffer.from('PDF content').toString('base64'));
      expect(options.attachments[0].encoding).to.equal('base64');
      expect((await Tab.findOne({ where: { id: tab.id } }))!.pdf).to.not.be.null;
    });

    it('should email the receipt once when its PDF has not been generated yet', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);

      fs.mkdirSync(TAB_RECEIPT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const sendStub = sinon.stub().resolves();
      sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as any);

      const paid = (await service.getTab(tab.id))!;
      expect(paid.pdf).to.be.null;
      expect(await service.sendReceiptOnce(paid)).to.be.true;
      expect(await service.sendReceiptOnce(paid)).to.be.false;
      expect(sendStub.calledOnce).to.be.true;
      expect((await Tab.findOne({ where: { id: tab.id } }))!.receiptSentAt).to.not.be.null;
    });

    it('should email the receipt once, even when its PDF was viewed first', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);

      fs.mkdirSync(TAB_RECEIPT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const sendStub = sinon.stub().resolves();
      sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as any);

      // Viewing the receipt in the dashboard stores its PDF.
      await new TabReceiptPdfService().getOrCreate((await service.getTab(tab.id))!);

      const paid = (await service.getTab(tab.id))!;
      expect(await service.sendReceiptOnce(paid)).to.be.true;
      expect(await service.sendReceiptOnce(paid)).to.be.false;
      expect(sendStub.calledOnce).to.be.true;
      expect((await Tab.findOne({ where: { id: tab.id } }))!.receiptSentAt).to.not.be.null;
    });

    describe('when Stripe reports the payment through the webhook', () => {
      function succeededEvent(intent: StripePaymentIntent): Stripe.Event {
        return {
          id: `evt_succeeded_${intent.id}`,
          type: 'payment_intent.succeeded',
          api_version: STRIPE_API_VERSION,
          data: { object: { id: intent.stripeId } as any },
        } as Stripe.Event;
      }

      /** Handle the event in one database transaction, like the webhook controller does. */
      function handle(event: Stripe.Event): Promise<void> {
        return AppDataSource.manager.transaction(
          (manager) => new StripeWebhookService(manager).handleWebhookEvent(event),
        );
      }

      async function depositTransferOf(intent: StripePaymentIntent) {
        const deposit = await StripeDeposit.findOne({
          where: { stripePaymentIntent: { id: intent.id } }, relations: { transfer: true },
        });
        return deposit!.transfer;
      }

      it('should roll back everything and reject when settling the tab fails, so Stripe retries', async () => {
        const tab = await openTab();
        await sell(tab);
        const intent = await pay(tab);

        // E.g. a lock-wait timeout while collectOnTerminal holds the tab row.
        const settleStub = sinon.stub(TabService.prototype, 'settlePaidIntent')
          .rejects(new Error('Lock wait timeout exceeded'));
        await expectRejection(handle(succeededEvent(intent)), Error);
        expect(settleStub.calledOnce).to.be.true;

        const statuses = await StripePaymentIntentStatus.find({ where: { stripePaymentIntent: { id: intent.id } } });
        expect(statuses.map((s) => s.state)).to.not.include(StripePaymentIntentState.SUCCEEDED);
        expect(await depositTransferOf(intent)).to.be.null;
        expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.LOCKED);

        // Stripe retries the event once the cause is gone.
        settleStub.restore();
        await handle(succeededEvent(intent));
        const paid = (await new TabService().getTab(tab.id))!;
        expect(paid.status).to.equal(TabStatus.PAID);
        expect(paid.transfer!.id).to.equal((await depositTransferOf(intent))!.id);
      });

      it('should accept a duplicate or conflicting event without failing, so Stripe stops retrying', async () => {
        const tab = await openTab();
        await sell(tab);
        const intent = await pay(tab);
        await handle(succeededEvent(intent));
        const transfer = await depositTransferOf(intent);

        await handle(succeededEvent(intent));
        await handle({ ...succeededEvent(intent), type: 'payment_intent.canceled' } as Stripe.Event);

        const statuses = await StripePaymentIntentStatus.find({ where: { stripePaymentIntent: { id: intent.id } } });
        expect(statuses.map((s) => s.state)).to.deep.equal([StripePaymentIntentState.SUCCEEDED]);
        expect((await depositTransferOf(intent))!.id).to.equal(transfer!.id);
        expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.PAID);
      });

      function eventOf(intent: StripePaymentIntent, type: Stripe.Event['type']): Stripe.Event {
        return { ...succeededEvent(intent), id: `evt_${type}_${intent.id}`, type } as Stripe.Event;
      }

      it('should log an error, not a warning, when a failed intent is charged after all', async () => {
        const tab = await openTab();
        await sell(tab);
        const intent = await pay(tab);
        // E.g. the cancel after the failure did not reach Stripe.
        cancelIntentStub.rejects(new Error('Stripe unreachable'));
        await handle(eventOf(intent, 'payment_intent.payment_failed'));

        const loggerProto = Object.getPrototypeOf(log4js.getLogger('StripeWebhookService'));
        const errorStub = sinon.stub(loggerProto, 'error');
        const warnStub = sinon.stub(loggerProto, 'warn');
        await handle(eventOf(intent, 'payment_intent.payment_failed'));
        expect(errorStub.calledWith('stripe_webhook.charge_not_booked')).to.be.false;
        expect(warnStub.calledWith('stripe_webhook.event_processed.conflict')).to.be.true;

        await handle(succeededEvent(intent));
        expect(errorStub.calledWith('stripe_webhook.charge_not_booked')).to.be.true;
      });

      /**
       * Record the order in which the webhook reads the tab and writes the
       * intent's status. Used to check the lock order on SQLite, which has no
       * row locks: the webhook must lock the tab before it inserts the status,
       * like cancelPayment does, or the two can deadlock on MariaDB.
       */
      function watchLockOrder() {
        const steps: string[] = [];
        const nameOf = (target: unknown) => (typeof target === 'function' ? target.name : String(target));
        const findOne = EntityManager.prototype.findOne;
        sinon.stub(EntityManager.prototype, 'findOne').callsFake(function (this: EntityManager, target: any, ...rest: any[]) {
          steps.push(`findOne ${nameOf(target)}`);
          return (findOne as any).call(this, target, ...rest);
        });
        const save = EntityManager.prototype.save;
        sinon.stub(EntityManager.prototype, 'save').callsFake(function (this: EntityManager, target: any, ...rest: any[]) {
          steps.push(`save ${nameOf(target)}`);
          return (save as any).call(this, target, ...rest);
        });
        return steps;
      }

      (['payment_intent.payment_failed', 'payment_intent.canceled'] as const).forEach((type) => {
        it(`should lock the tab before recording ${type}, in the same order as cancelPayment`, async () => {
          const tab = await openTab();
          await sell(tab);
          const intent = await pay(tab);

          const steps = watchLockOrder();
          await handle(eventOf(intent, type));

          const tabRead = steps.indexOf('findOne Tab');
          const statusWrite = steps.indexOf('save StripePaymentIntentStatus');
          expect(tabRead, steps.join(', ')).to.be.at.least(0);
          expect(statusWrite, steps.join(', ')).to.be.at.least(0);
          expect(tabRead, steps.join(', ')).to.be.lessThan(statusWrite);
          expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
        });
      });

      it.runIf(ON_MARIADB)('should not deadlock when the cashier cancels while the card is declined', async () => {
        const tab = await openTab();
        await sell(tab);
        const intent = await pay(tab);

        // Interleave the two transactions: the webhook has recorded FAILED,
        // and the cashier holds the tab lock and is about to cancel the intent.
        let cashierHoldsTab!: () => void;
        const cashierLocked = new Promise<void>((resolve) => { cashierHoldsTab = resolve; });
        let webhookRecorded!: () => void;
        const statusRecorded = new Promise<void>((resolve) => { webhookRecorded = resolve; });

        const reopen = TabService.prototype.reopenAfterStripe;
        sinon.stub(TabService.prototype, 'reopenAfterStripe').callsFake(async function (this: TabService, ...args) {
          webhookRecorded();
          // Times out once the webhook holds the tab lock and the cashier waits for it.
          await Promise.race([cashierLocked, sleep(1000)]);
          return reopen.apply(this, args);
        });
        retrieveReaderStub.callsFake(async () => {
          cashierHoldsTab();
          await Promise.race([statusRecorded, sleep(1000)]);
          return {
            id: FAKE_READER_ID,
            action: { type: 'process_payment_intent', process_payment_intent: { payment_intent: intent.stripeId } },
          } as any;
        });

        const results = await Promise.allSettled([
          handle(eventOf(intent, 'payment_intent.payment_failed')),
          AppDataSource.manager.transaction((manager) => new TabService(manager).cancelPayment(tab.id)),
        ]);

        const errors = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => r.reason);
        // The cashier may find the tab already reopened by the webhook. Neither
        // may deadlock. A deadlock in cancelPayment surfaces as "can no longer
        // be cancelled", because any error from cancelling the intent does.
        errors.forEach((e) => {
          expect(e, String(e)).to.be.instanceOf(TabStateError);
          expect(e.message, String(e)).to.not.match(/can no longer be cancelled/);
        });
        expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
      }, 30000);

      it.runIf(ON_MARIADB)('should handle canceled sent before FAILED commits without failing or recording CANCELLED next to FAILED', async () => {
        const tab = await openTab();
        await sell(tab);
        const intent = await pay(tab);

        // reopenAfterStripe cancels the failed intent at Stripe, inside the
        // webhook's transaction. Stripe answers with payment_intent.canceled
        // right away, handled in its own transaction while FAILED is not
        // committed yet.
        let canceledHandled: Promise<unknown> = Promise.resolve();
        cancelIntentStub.callsFake(async () => {
          canceledHandled = handle(eventOf(intent, 'payment_intent.canceled')).then((): unknown => undefined, (e: unknown) => e);
          // Give the second handler time to read and block on the intent row.
          await sleep(500);
          return { status: 'canceled' } as any;
        });

        await handle(eventOf(intent, 'payment_intent.payment_failed'));
        // Neither handler may fail (a deadlock, say), or Stripe has to retry.
        const canceledError = await canceledHandled;
        expect(canceledError, String(canceledError)).to.be.undefined;

        const statuses = await StripePaymentIntentStatus.find({ where: { stripePaymentIntent: { id: intent.id } } });
        const states = statuses.map((st) => st.state);
        expect(states).to.include(StripePaymentIntentState.FAILED);
        expect(states).to.not.include(StripePaymentIntentState.CANCELLED);
        expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
      }, 30000);
    });

    it('should release the receipt claim when emailing it fails', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);

      fs.mkdirSync(TAB_RECEIPT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const sendStub = sinon.stub().rejects(new Error('SMTP down'));
      sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as any);

      const paid = (await service.getTab(tab.id))!;
      await expectRejection(service.sendReceiptOnce(paid), Error);
      expect((await Tab.findOne({ where: { id: tab.id } }))!.receiptSentAt).to.be.null;

      sendStub.resolves();
      expect(await service.sendReceiptOnce(paid)).to.be.true;
    });

    it('should reopen the tab when the card payment fails, so it can be paid again', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const failed = await pay(tab);

      await new StripeWebhookService().createNewPaymentIntentStatus(failed.id, StripePaymentIntentState.FAILED);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
      // A failed intent could still be charged at Stripe, so it is cancelled.
      expect(cancelIntentStub.calledOnceWith(failed.stripeId)).to.be.true;

      // A retry mints a fresh intent for the same amount.
      const retry = await pay(tab);
      expect(retry.id).to.not.equal(failed.id);
      expect(retry.amount.getAmount()).to.equal(failed.amount.getAmount());
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.LOCKED);
    });

    it('should keep the tab locked when a failed intent can no longer be cancelled', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const failed = await pay(tab);
      cancelIntentStub.rejects(Object.assign(new Error('Unexpected state'), { payment_intent: { status: 'succeeded' } }));

      // Must not throw: that would roll back the webhook's own status update.
      await new StripeWebhookService().createNewPaymentIntentStatus(failed.id, StripePaymentIntentState.FAILED);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.LOCKED);
      await expectRejection(
        new TransactionService().verifyTransaction(ctx.buildRequest(tab.user.id)),
        LockedTabTransactionError,
      );
    });

    it('should reopen the tab when a failed intent was already cancelled at Stripe', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const failed = await pay(tab);
      cancelIntentStub.rejects(Object.assign(new Error('Unexpected state'), { payment_intent: { status: 'canceled' } }));

      await new StripeWebhookService().createNewPaymentIntentStatus(failed.id, StripePaymentIntentState.FAILED);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
    });

    it('should not cancel the intent when Stripe cancelled it', async () => {
      const tab = await openTab();
      await sell(tab);
      const intent = await pay(tab);

      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.CANCELLED);
      expect((await new TabService().getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
      expect(cancelIntentStub.called).to.be.false;
    });

    it('should ignore Stripe ending an attempt that is no longer in progress', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const old = await pay(tab);
      await service.cancelPayment(tab.id);
      await pay(tab);

      await service.reopenAfterStripe(old);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.LOCKED);
    });

    it('should do nothing when Stripe ends an attempt on a tab that was reopened meanwhile', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);
      await service.cancelPayment(tab.id);

      // Must not throw: that would roll back the webhook's own status update.
      await service.reopenAfterStripe(intent);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
    });

    it('should only report the attempt that settled the tab as the one it was paid with', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const cancelled = await pay(tab);
      await service.cancelPayment(tab.id);
      const settling = await pay(tab);
      await new StripeWebhookService().createNewPaymentIntentStatus(settling.id, StripePaymentIntentState.SUCCEEDED);

      const paid = (await service.getTab(tab.id))!;
      expect(await service.wasPaidWith(paid, settling.id)).to.be.true;
      expect(await service.wasPaidWith(paid, cancelled.id)).to.be.false;
    });

    it('should not start a payment on an unknown or busy reader', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await expectRejection(service.startPayment(tab.id, 'unknown_reader'), TerminalNotFoundError);

      listReadersStub.resolves({
        data: [{
          id: FAKE_READER_ID, label: 'Bar', status: 'online', action: { status: 'in_progress' },
        }],
      } as any);
      await expectRejection(service.startPayment(tab.id, FAKE_READER_ID), TerminalUnavailableError);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
    });

    it('should not start a second payment while one is in progress', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await pay(tab);
      await expectRejection(service.startPayment(tab.id, FAKE_READER_ID), TabStateError);
      expect(await TabPaymentAttempt.count({ where: { tabId: tab.id } })).to.equal(1);
    });

    it('should leave the reader alone when it is collecting another payment and SudoSOS cancels', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);
      // Our action ended without a webhook, and the reader moved on to someone else's payment.
      readerProcesses('pi_other');

      const reopened = await service.cancelPayment(tab.id);
      expect(reopened.status).to.equal(TabStatus.OPEN);
      expect(cancelActionStub.called).to.be.false;
      expect(cancelIntentStub.calledOnceWith(intent.stripeId)).to.be.true;
    });

    it('should leave an idle reader alone when SudoSOS cancels', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await pay(tab);
      readerProcesses(undefined);

      expect((await service.cancelPayment(tab.id)).status).to.equal(TabStatus.OPEN);
      expect(cancelActionStub.called).to.be.false;
    });

    it('should cancel the reader action when the refused payment is still on the reader', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await service.startPayment(tab.id, FAKE_READER_ID);
      const intent = await latestIntent(tab);
      // E.g. a timeout: the reader did take the payment, but the call failed.
      processIntentStub.rejects(new Error('Timeout'));
      readerProcesses(intent.stripeId);

      expect(await service.collectOnTerminal(tab.id)).to.be.false;
      expect(cancelActionStub.calledOnceWith(FAKE_READER_ID)).to.be.true;
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
    });

    it('should leave the reader alone when the refused payment is not on the reader', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await service.startPayment(tab.id, FAKE_READER_ID);
      processIntentStub.rejects(new Error('Reader offline'));
      readerProcesses('pi_other');

      expect(await service.collectOnTerminal(tab.id)).to.be.false;
      expect(cancelActionStub.called).to.be.false;
      expect(cancelIntentStub.calledOnce).to.be.true;
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
    });

    it('should leave the reader alone and throw TerminalUnavailableError when it is busy', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await service.startPayment(tab.id, FAKE_READER_ID);
      processIntentStub.rejects(Object.assign(new Error('Reader busy'), { code: 'terminal_reader_busy' }));

      await expectRejection(service.collectOnTerminal(tab.id), TerminalUnavailableError);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.OPEN);
      expect(cancelIntentStub.calledOnce).to.be.true;
      expect(cancelActionStub.called).to.be.false;
    });

    it('should keep the tab locked when the reader refuses and the payment cannot be cancelled', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await service.startPayment(tab.id, FAKE_READER_ID);
      processIntentStub.rejects(new Error('Reader offline'));
      cancelIntentStub.rejects(Object.assign(new Error('Unexpected state'), { payment_intent: { status: 'succeeded' } }));

      await expectRejection(service.collectOnTerminal(tab.id), TabStateError);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.LOCKED);
    });

    it('should not collect a payment that was cancelled before the reader was told', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await service.startPayment(tab.id, FAKE_READER_ID);
      await service.cancelPayment(tab.id);

      await expectRejection(service.collectOnTerminal(tab.id), TabStateError);
      expect(processIntentStub.called).to.be.false;
    });

    it('should still edit and delete purchases on an open tab', async () => {
      const tab = await openTab();
      const first = await sell(tab);
      const second = await sell(tab);
      const transactionService = new TransactionService();

      const updated = await transactionService.updateTransaction(first.id, ctx.buildRequest(tab.user.id));
      expect(updated).to.not.be.undefined;
      await transactionService.deleteTransaction(second.id);
      expect((await new TabService().getOutstanding(tab)).getAmount()).to.equal(ctx.price);
    });

    describe('with a cached balance that points at the changed purchase', () => {
      /**
       * Cache the balances of the tab user and the seller, so the cache row's
       * lastTransactionId is the given purchase, like the updateBalances cron
       * does. Deleting that purchase cascades to the cache row inside the tab's
       * database transaction, which locks it on MariaDB.
       */
      async function cacheBalances(tab: Tab, transaction: Transaction): Promise<number[]> {
        const full = await new TransactionService().getSingleTransaction(transaction.id);
        const ids = [tab.user.id, ...full!.subTransactions.map((s) => s.to.id)];
        await new BalanceService().updateBalances({ ids });
        const cached = await Balance.find({ where: { userId: In(ids) }, relations: { lastTransaction: true } });
        expect(cached.find((b) => b.userId === tab.user.id)?.lastTransaction?.id).to.equal(transaction.id);
        return ids;
      }

      /**
       * Record whether the balance cache is cleared outside the tab's database
       * transaction. On MariaDB that clear waits for the row lock the
       * transaction holds, until innodb_lock_wait_timeout. SQLite has a single
       * writer, so this records the cause instead of the hang.
       */
      function watchCacheClears() {
        const outside: string[] = [];
        sinon.spy(Balance, 'delete');
        const original = BalanceService.prototype.clearBalanceCache;
        sinon.stub(BalanceService.prototype, 'clearBalanceCache').callsFake(async function (this: BalanceService, ids) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { manager } = this as any;
          if (!manager.queryRunner?.isTransactionActive) outside.push('clearBalanceCache on a manager outside a transaction');
          return original.call(this, ids);
        });
        return () => [
          ...outside,
          ...((Balance.delete as sinon.SinonSpy).called ? ['Balance.delete on the global connection'] : []),
        ];
      }

      it('should delete the purchase and clear the cache inside the tab transaction', async () => {
        const tab = await openTab();
        await sell(tab);
        const latest = await sell(tab);
        const ids = await cacheBalances(tab, latest);
        const clearedOutside = watchCacheClears();

        await new TransactionService().deleteTransaction(latest.id);

        expect(clearedOutside()).to.deep.equal([]);
        expect(await Balance.count({ where: { userId: In(ids) } })).to.equal(0);
        expect((await new BalanceService().getBalance(tab.user.id)).amount.amount).to.equal(-ctx.price);
      });

      it('should edit the purchase and clear the cache inside the tab transaction', async () => {
        const tab = await openTab();
        await sell(tab);
        const latest = await sell(tab);
        const ids = await cacheBalances(tab, latest);
        const clearedOutside = watchCacheClears();

        const updated = await new TransactionService().updateTransaction(latest.id, ctx.buildRequest(tab.user.id));

        expect(updated).to.not.be.undefined;
        expect(clearedOutside()).to.deep.equal([]);
        expect(await Balance.count({ where: { userId: In(ids) } })).to.equal(0);
        expect((await new BalanceService().getBalance(tab.user.id)).amount.amount).to.equal(-2 * ctx.price);
      });
    });

    it('should refuse a purchase that was validated before the payment started', async () => {
      const tab = await openTab();
      await sell(tab);
      const transactionService = new TransactionService();
      const req = ctx.buildRequest(tab.user.id);
      const { valid, context } = await transactionService.verifyTransaction(req);
      expect(valid).to.be.true;

      await pay(tab);
      await expectRejection(transactionService.createTransaction(req, context!), LockedTabTransactionError);
      expect((await new TabService().getOutstanding(tab)).getAmount()).to.equal(ctx.price);
    });

    it('should throw LockedTabTransactionError when moving a transaction onto a cancelled tab', async () => {
      const open = await openTab('Open tab');
      const transaction = await sell(open);
      const cancelled = await openTab('Cancelled tab');
      await new TabService().cancelTab(cancelled.id);

      await expectRejection(
        new TransactionService().updateTransaction(transaction.id, ctx.buildRequest(cancelled.user.id)),
        LockedTabTransactionError,
      );
      const after = await Transaction.findOne({ where: { id: transaction.id }, relations: { from: true } });
      expect(after!.from.id).to.equal(open.user.id);
    });

    it('should decide paid-tab errors from the locked rows instead of a stale plain read', async () => {
      const paid = await openTab('Paid tab');
      const paidTx = await sell(paid);
      const open = await openTab('Open tab');
      const openTx = await sell(open);
      const intent = await pay(paid);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);

      // Simulate a REPEATABLE READ transaction whose plain read predates settlement.
      sinon.stub(TransactionService.prototype, 'isPaidByTerminal').resolves(false);
      const transactionService = new TransactionService();

      await expectRejection(
        transactionService.updateTransaction(paidTx.id, ctx.buildRequest(open.user.id)),
        TerminalPaidTransactionError,
      );
      await expectRejection(
        transactionService.deleteTransaction(paidTx.id),
        TerminalPaidTransactionError,
      );
      // Moving an unpaid purchase onto a paid tab is rejected as a non-open tab, not as paid by terminal.
      await expectRejection(
        transactionService.updateTransaction(openTx.id, ctx.buildRequest(paid.user.id)),
        LockedTabTransactionError,
      );
    });

    it('should decide whether a tab is open from the locked rows when editing, not from a stale plain read', async () => {
      const tab = await openTab();
      const transaction = await sell(tab);

      // On MariaDB, updateTransaction's first read fixes the REPEATABLE READ
      // snapshot. When a concurrent cancelPayment then reopens the tab, the
      // locking read sees OPEN, but plain reads still see LOCKED. Simulate that
      // snapshot: plain reads of this tab say it is being paid.
      const stale = Object.assign(new Tab(), await Tab.findOne({ where: { id: tab.id }, loadEagerRelations: false }), {
        lockedAt: new Date(),
      });
      const findOne = EntityManager.prototype.findOne;
      sinon.stub(EntityManager.prototype, 'findOne').callsFake(function (this: EntityManager, target: any, options: any) {
        if (target === Tab && !options?.lock && options?.where?.userId === tab.user.id) return Promise.resolve(stale);
        return (findOne as any).call(this, target, options);
      });

      const updated = await new TransactionService().updateTransaction(transaction.id, ctx.buildRequest(tab.user.id));
      expect(updated).to.not.be.undefined;
    });

    it('should reopen the tab when the reader has no action left to cancel', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await pay(tab);
      cancelActionStub.rejects(new Error('Reader has no action'));

      const reopened = await service.cancelPayment(tab.id);
      expect(reopened.status).to.equal(TabStatus.OPEN);
    });

    it('should treat an intent that Stripe already cancelled as cancelled', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await pay(tab);
      cancelIntentStub.rejects(Object.assign(new Error('Unexpected state'), { payment_intent: { status: 'canceled' } }));

      expect((await service.cancelPayment(tab.id)).status).to.equal(TabStatus.OPEN);
    });

    it('should credit a late payment that covers less than the tab owes now, but keep the tab open', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      const intent = await pay(tab);
      await service.cancelPayment(tab.id);
      await sell(tab);

      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const after = (await service.getTab(tab.id))!;
      expect(after.status).to.equal(TabStatus.OPEN);
      expect(after.transfer).to.be.null;
      expect((await service.getOutstanding(after)).getAmount()).to.equal(ctx.price);
      expect((await User.findOne({ where: { id: tab.user.id } }))!.active).to.be.true;

      // The rest can be paid as usual.
      await new StripeWebhookService().createNewPaymentIntentStatus((await pay(tab)).id, StripePaymentIntentState.SUCCEEDED);
      expect((await service.getTab(tab.id))!.status).to.equal(TabStatus.PAID);
    });

    it('should credit a late payment but leave an invoiced tab as it is', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      // The payment is cancelled, but Stripe still reports it succeeded later.
      const intent = await pay(tab);
      await service.cancelPayment(tab.id);
      await service.convertToInvoiceAccount(tab.id, ctx.admin);

      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const after = (await service.getTab(tab.id))!;
      expect(after.status).to.equal(TabStatus.INVOICED);
      expect(after.transfer).to.be.null;
      const user = await User.findOne({ where: { id: tab.user.id } });
      expect(user!.type).to.equal(UserType.INVOICE);
      expect(user!.active).to.be.false;
      // The card was charged, so the credit is kept.
      expect((await new BalanceService().getBalance(tab.user.id)).amount.amount).to.equal(0);
    });
  });

  describe('emitting transaction:created for a tab sale', () => {
    /**
     * Wrap EntityManager.transaction so the test knows when the tab sale's own
     * database transaction has finished, and can make its commit fail.
     */
    function watchCommit(failCommit = false) {
      const state = { committed: false };
      const transaction = EntityManager.prototype.transaction;
      sinon.stub(EntityManager.prototype, 'transaction').callsFake(async function (this: EntityManager, ...args: any[]) {
        const result = await (transaction as any).apply(this, args);
        if (failCommit) throw new Error('Commit failed');
        state.committed = true;
        return result;
      });
      return state;
    }

    it('should emit once, after the sale is committed', async () => {
      const tab = await openTab();
      const commit = watchCommit();
      const committedAtEmit: boolean[] = [];
      sinon.stub(WebSocketService, 'emitTransactionCreated').callsFake(async () => {
        committedAtEmit.push(commit.committed);
      });

      await sell(tab);
      expect(committedAtEmit).to.deep.equal([true]);
    });

    it('should not emit when the sale is rolled back', async () => {
      const tab = await openTab();
      watchCommit(true);
      const emitStub = sinon.stub(WebSocketService, 'emitTransactionCreated').resolves();

      await expectRejection(sell(tab), Error);
      expect(emitStub.called).to.be.false;
    });
  });

  describe('receipt', () => {
    it('should list each product revision once with the quantity bought, even after the product was removed', async () => {
      const tab = await openTab();
      const first = await sell(tab);
      await sell(tab);
      const intent = await pay(tab);
      await new StripeWebhookService().createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED);
      const paid = (await new TabService().getTab(tab.id))!;

      const row = (await new TransactionService().getSingleTransaction(first.id))!
        .subTransactions[0].subTransactionRows[0];
      await AppDataSource.getRepository(Product).softDelete(row.product.productId);
      try {
        const params = await new TabReceiptPdfService().getParameters(paid);
        expect(params.items).to.deep.equal([{
          description: row.product.name,
          qty: 2,
          unitPriceInclVat: ctx.price,
          vatRate: row.product.vat.percentage,
        }]);
        expect(params.totalPaid).to.equal(paid.transfer!.amountInclVat.getAmount());
        expect(params.totalPaid).to.equal(2 * ctx.price);
      } finally {
        await AppDataSource.getRepository(Product).restore(row.product.productId);
      }
    });
  });

  describe('emitUpdatesForUsers', () => {
    it('should emit the current state of the tabs of the given users', async () => {
      const emitStub = sinon.stub(WebSocketService, 'emitTabUpdated').resolves();
      const tab = await openTab();
      await sell(tab);

      await new TabService().emitUpdatesForUsers([tab.user.id]);

      expect(emitStub.calledOnce).to.be.true;
      const emitted = emitStub.firstCall.args[0];
      expect(emitted.id).to.equal(tab.id);
      const outstanding = (await new TabService().getOutstanding(tab)).getAmount();
      expect(outstanding).to.be.greaterThan(0);
      expect(emitted.outstanding.amount).to.equal(outstanding);
    });

    it('should skip users without a tab', async () => {
      const emitStub = sinon.stub(WebSocketService, 'emitTabUpdated').resolves();
      await new TabService().emitUpdatesForUsers([ctx.admin.id]);
      expect(emitStub.called).to.be.false;
    });

    it('should emit a single tab update via emitUpdate and swallow failures', async () => {
      const emitStub = sinon.stub(WebSocketService, 'emitTabUpdated').resolves();
      const tab = await openTab();

      await new TabService().emitUpdate(tab);
      expect(emitStub.calledOnce).to.be.true;
      expect(emitStub.firstCall.args[0].id).to.equal(tab.id);

      emitStub.rejects(new Error('no socket'));
      await new TabService().emitUpdate(tab);
    });
  });

  describe('updateTab', () => {
    it('should keep the tab user name in sync without copying the contact email', async () => {
      const tab = await openTab();
      const updated = await new TabService().updateTab(tab.id, { name: 'Renamed', contactEmail: 'new@example.com' });
      expect(updated.name).to.equal('Renamed');
      expect(updated.contactEmail).to.equal('new@example.com');
      const user = await User.findOne({ where: { id: tab.user.id } });
      expect(user!.firstName).to.equal('Renamed');
      expect(user!.email).to.equal('');
    });

    it('should not update a tab that is being paid', async () => {
      const tab = await openTab();
      await sell(tab);
      await pay(tab);
      await expectRejection(new TabService().updateTab(tab.id, { name: 'Renamed' }), TabStateError);
    });

    it('should not overwrite columns changed in the database between read and write', async () => {
      const tab = await openTab();
      await sell(tab);
      const stamp = new Date('2026-05-01T12:00:00.000Z');
      // Modify another column directly in the database after startPayment has
      // read the tab row and before it writes lockedAt.
      listReadersStub.callsFake(async () => {
        await Tab.update(tab.id, { receiptSentAt: stamp });
        return { data: [{ id: FAKE_READER_ID, label: 'Bar', status: 'online' }] } as any;
      });

      const locked = await new TabService().startPayment(tab.id, FAKE_READER_ID);
      expect(locked.status).to.equal(TabStatus.LOCKED);
      const stored = await Tab.findOne({ where: { id: tab.id } });
      expect(stored!.receiptSentAt?.toISOString()).to.equal(stamp.toISOString());
    });
  });

  describe('getTabs', () => {
    it('should filter on status and report the outstanding amount and reader', async () => {
      const open = await openTab('Open tab');
      await sell(open);
      const locked = await openTab('Locked tab');
      await sell(locked);
      await sell(locked);
      await pay(locked);
      const service = new TabService();

      const [lockedTabs] = await service.getTabs({ status: TabStatus.LOCKED });
      expect(lockedTabs.map((t) => t.id)).to.include(locked.id);
      expect(lockedTabs.map((t) => t.id)).to.not.include(open.id);
      lockedTabs.forEach((t) => expect(t.status).to.equal(TabStatus.LOCKED));

      const [openTabs] = await service.getTabs({ status: TabStatus.OPEN });
      expect(openTabs.map((t) => t.id)).to.include(open.id);
      expect(openTabs.map((t) => t.id)).to.not.include(locked.id);

      const responses = await service.toResponses([open, (await service.getTab(locked.id))!]);
      expect(responses[0].outstanding.amount).to.equal(ctx.price);
      expect(responses[0].processedByTerminal).to.be.undefined;
      expect(responses[1].outstanding.amount).to.equal(2 * ctx.price);
      expect(responses[1].processedByTerminal).to.equal(FAKE_READER_ID);
    });

    it('should agree with Tab.status for every combination of status timestamps', async () => {
      const stamp = new Date('2026-05-01T12:00:00.000Z');
      const created: Tab[] = [];
      for (let mask = 0; mask < 16; mask++) {
        const tab = await openTab(`Combo ${mask}`);
        await Tab.update(tab.id, {
          paidAt: mask & 1 ? stamp : null,
          invoicedAt: mask & 2 ? stamp : null,
          cancelledAt: mask & 4 ? stamp : null,
          lockedAt: mask & 8 ? stamp : null,
        });
        created.push((await Tab.findOne({ where: { id: tab.id } }))!);
      }

      const createdIds = new Set(created.map((t) => t.id));
      const service = new TabService();
      const seenIds = new Set<number>();

      for (const status of Object.values(TabStatus)) {
        const [tabs] = await service.getTabs({ status }, { take: 200 });
        const matched = tabs.filter((t) => createdIds.has(t.id)).map((t) => t.id).sort((a, b) => a - b);
        const expected = created.filter((t) => t.status === status).map((t) => t.id).sort((a, b) => a - b);
        expect(matched, `status ${status}`).to.deep.equal(expected);
        matched.forEach((id) => {
          expect(seenIds.has(id), `tab ${id} matched multiple statuses`).to.be.false;
          seenIds.add(id);
        });
      }
      expect(seenIds.size).to.equal(created.length);
    });
  });

  describe('cancelTab', () => {
    it('should cancel a tab without purchases', async () => {
      const tab = await openTab();
      const cancelled = await new TabService().cancelTab(tab.id);
      expect(cancelled.status).to.equal(TabStatus.CANCELLED);
    });

    it('should not cancel a tab with purchases', async () => {
      const tab = await openTab();
      await sell(tab);
      await expectRejection(new TabService().cancelTab(tab.id), TabStateError);
    });
  });

  describe('convertToInvoiceAccount', () => {
    // Entered on the invoice, since the invoice account has no default address.
    const invoiceAddress = {
      street: 'Groene Loper 5', postalCode: '5612 AE', city: 'Eindhoven', country: 'Netherlands',
    };

    it('should turn the tab user into an invoice account that can be invoiced', async () => {
      const tab = await openTab();
      const t1 = await sell(tab);
      const t2 = await sell(tab);
      const service = new TabService();

      const invoiced = await service.convertToInvoiceAccount(tab.id, ctx.admin);
      expect(invoiced.status).to.equal(TabStatus.INVOICED);
      const user = await User.findOne({ where: { id: tab.user.id } });
      expect(user!.type).to.equal(UserType.INVOICE);
      expect(user!.email).to.equal(tab.contactEmail);
      expect(user!.active).to.be.false;
      expect(user!.canGoIntoDebt).to.be.false;
      const invoiceUser = await InvoiceUser.findOne({ where: { userId: tab.user.id } });
      expect(invoiceUser).to.not.be.null;
      expect(invoiceUser!.automatic).to.be.false;
      expect(invoiceUser!.street).to.equal('');

      // No new purchases on an invoiced tab, because its account is closed.
      const transactionService = new TransactionService();
      const { valid } = await transactionService.verifyTransaction(ctx.buildRequest(tab.user.id));
      expect(valid).to.be.false;

      // Editing an existing purchase on the converted account still works.
      const updated = await transactionService.updateTransaction(t1.id, ctx.buildRequest(tab.user.id));
      expect(updated).to.not.be.undefined;

      const outstanding = await service.getOutstanding(tab);
      await new InvoiceService().createInvoice({
        forId: tab.user.id,
        byId: ctx.admin.id,
        transactionIDs: [t1.id, t2.id],
        amount: outstanding.toObject(),
        addressee: tab.contactName,
        description: tab.name,
        reference: `TAB-${tab.id}`,
        date: new Date(),
        ...invoiceAddress,
      });
      const balance = await new BalanceService().getBalance(tab.user.id);
      expect(balance.amount.amount).to.equal(0);
    });

    it('should not convert a tab that is being paid', async () => {
      const tab = await openTab();
      await sell(tab);
      const service = new TabService();
      await pay(tab);
      await expectRejection(service.convertToInvoiceAccount(tab.id, ctx.admin), TabStateError);
    });
  });
});
