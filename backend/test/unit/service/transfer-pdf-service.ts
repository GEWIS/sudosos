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
import sinon, { SinonStub } from 'sinon';
import { DataSource } from 'typeorm';
import Database from '../../../src/database/database';
import Transfer from '../../../src/entity/transactions/transfer';
import User from '../../../src/entity/user/user';
import TransferPdfService from '../../../src/service/pdf/transfer-pdf-service';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { UserSeeder } from '../../seed';
import Invoice from '../../../src/entity/invoices/invoice';
import WriteOff from '../../../src/entity/transactions/write-off';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import Fine from '../../../src/entity/fine/fine';
import FineHandoutEvent from '../../../src/entity/fine/fineHandoutEvent';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { DecoratedTransferError, NotFoundError } from '../../../src/errors';

describe('TransferPdfService', () => {
  let connection: DataSource;
  let service: TransferPdfService;
  let users: User[];
  let compileStub: SinonStub;

  beforeAll(async () => {
    connection = await Database.initialize();
    await truncateAllTables(connection);
    users = await new UserSeeder().seed();
    service = new TransferPdfService(connection.manager);
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  beforeEach(() => {
    compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
  });

  afterEach(() => {
    if (compileStub) {
      compileStub.restore();
    }
  });

  describe('getParameters', () => {
    it('should return correct parameters for undecorated transfer', async () => {
      const transfer = await Transfer.save({
        fromId: users[0].id,
        toId: users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const params = await service.getParameters(transfer);

      expect(params.transferId).to.equal(transfer.id.toString());
      expect(params.fromUserFirstName).to.equal(users[0].firstName);
      expect(params.fromUserLastName).to.equal(users[0].lastName);
      expect(params.fromAccount).to.equal(users[0].id.toString());
      expect(params.toUserFirstName).to.equal(users[1].firstName);
      expect(params.toUserLastName).to.equal(users[1].lastName);
      expect(params.toAccount).to.equal(users[1].id.toString());
      expect(params.description).to.equal('Test transfer');
      expect(params.amount).to.equal(transfer.amountInclVat.toFormat());
    });

    it('should throw error if transfer has invoice', async () => {
      const transfer = await Transfer.save({
        fromId: users[0].id,
        toId: users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const invoice = await Invoice.save({
        to: users[1],
        transfer,
        addressee: 'Test Addressee',
        reference: 'TEST-REF-001',
        street: 'Test Street',
        postalCode: '1234AB',
        city: 'Test City',
        country: 'Netherlands',
        version: 1,
      });

      transfer.invoice = invoice;
      await Transfer.save(transfer);

      await expect(service.getParameters(transfer)).to.be.rejectedWith(
        DecoratedTransferError,
        `Transfer ${transfer.id} belongs to another record that has its own document.`,
      );
    });

    it('should throw error if transfer has writeOff', async () => {
      const transfer = await Transfer.save({
        fromId: null,
        toId: users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const writeOff = await WriteOff.save({
        to: users[0],
        transfer,
        amount: DineroTransformer.Instance.from(100),
        version: 1,
      });

      transfer.writeOff = writeOff;
      await Transfer.save(transfer);

      await expect(service.getParameters(transfer)).to.be.rejectedWith(
        DecoratedTransferError,
        `Transfer ${transfer.id} belongs to another record that has its own document.`,
      );
    });

    it('should throw error if transfer has deposit', async () => {
      const transfer = await Transfer.save({
        fromId: null,
        toId: users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'test_pi_123',
        amount: DineroTransformer.Instance.from(100),
        paymentIntentStatuses: [],
        version: 1,
      });

      const deposit = await StripeDeposit.save({
        transfer,
        to: users[0],
        stripePaymentIntent,
        version: 1,
      });

      transfer.deposit = deposit;
      await Transfer.save(transfer);

      await expect(service.getParameters(transfer)).to.be.rejectedWith(
        DecoratedTransferError,
        `Transfer ${transfer.id} belongs to another record that has its own document.`,
      );
    });

    it('should throw error if transfer has payoutRequest', async () => {
      const transfer = await Transfer.save({
        fromId: users[0].id,
        toId: null,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const payoutRequest = await PayoutRequest.save({
        requestedBy: users[0],
        transfer,
        amount: DineroTransformer.Instance.from(100),
        bankAccountNumber: 'NL91ABNA0417164300',
        bankAccountName: 'Test Account',
        version: 1,
      });

      transfer.payoutRequest = payoutRequest;
      await Transfer.save(transfer);

      await expect(service.getParameters(transfer)).to.be.rejectedWith(
        DecoratedTransferError,
        `Transfer ${transfer.id} belongs to another record that has its own document.`,
      );
    });

    it('should throw error if transfer has fine', async () => {
      const transfer = await Transfer.save({
        fromId: users[0].id,
        toId: null,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const fineHandoutEvent = await FineHandoutEvent.save({
        referenceDate: new Date(),
        createdBy: users[0],
        version: 1,
      });

      const userFineGroup = await UserFineGroup.save({
        user: users[0],
        userId: users[0].id,
        version: 1,
      });

      const fine = await Fine.save({
        fineHandoutEvent,
        userFineGroup,
        transfer,
        amount: DineroTransformer.Instance.from(100),
        version: 1,
      });

      transfer.fine = fine;
      await Transfer.save(transfer);

      await expect(service.getParameters(transfer)).to.be.rejectedWith(
        DecoratedTransferError,
        `Transfer ${transfer.id} belongs to another record that has its own document.`,
      );
    });

    it('should throw error if transfer not found', async () => {
      const transfer = Object.assign(new Transfer(), { id: 99999 });

      await expect(service.getParameters(transfer)).to.be.rejectedWith(
        NotFoundError,
        'Transfer not found',
      );
    });

    it('should return parameters if transfer has a seller payout', async () => {
      const transfer = await Transfer.save({
        fromId: users[0].id,
        toId: null,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Seller payout transfer',
        version: 1,
      });

      await SellerPayout.save({
        requestedBy: users[0],
        transfer,
        amount: DineroTransformer.Instance.from(100),
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-01-02'),
        reference: 'SELLER-PAYOUT-001',
        version: 1,
      });

      const params = await service.getParameters(transfer);

      expect(params.transferId).to.equal(transfer.id.toString());
      expect(params.description).to.equal('Seller payout transfer');
    });

    it('should return parameters if transfer is a credit invoice transfer', async () => {
      const invoiceTransfer = await Transfer.save({
        fromId: null,
        toId: users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Invoice transfer',
        version: 1,
      });

      const transfer = await Transfer.save({
        fromId: users[1].id,
        toId: null,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Credit invoice transfer',
        version: 1,
      });

      await Invoice.save(Object.assign(new Invoice(), {
        to: users[1],
        addressee: 'Test Addressee',
        reference: 'CREDIT-REF-001',
        street: 'Test Street',
        postalCode: '1234AB',
        city: 'Test City',
        country: 'Netherlands',
        transfer: invoiceTransfer,
        creditTransfer: transfer,
        date: new Date(),
        subTransactionRows: [],
        invoiceStatus: [],
        version: 1,
      }));

      const params = await service.getParameters(transfer);

      expect(params.transferId).to.equal(transfer.id.toString());
      expect(params.description).to.equal('Credit invoice transfer');
    });

    it('should return parameters if transfer belongs to a payment request', async () => {
      const paymentRequest = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
        for: users[1],
        createdBy: users[0],
        amount: DineroTransformer.Instance.from(100),
        expiresAt: new Date('2026-12-31'),
        version: 1,
      }));

      const transfer = await Transfer.save({
        fromId: null,
        toId: users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Payment request transfer',
        paymentRequest,
        version: 1,
      });

      const params = await service.getParameters(transfer);

      expect(params.transferId).to.equal(transfer.id.toString());
      expect(params.description).to.equal('Payment request transfer');
    });
  });

  describe('pdf', () => {
    it('should create PDF buffer for undecorated transfer', async () => {
      const transfer = await Transfer.save({
        fromId: users[0].id,
        toId: users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const pdfBuffer = await service.pdf(transfer);

      expect(pdfBuffer).to.be.instanceOf(Buffer);
      expect(compileStub).to.have.been.calledOnce;
    });
  });
});

