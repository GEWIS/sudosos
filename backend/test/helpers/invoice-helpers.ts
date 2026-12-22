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
import User from '../../src/entity/user/user';
import InvoiceService from '../../src/service/invoice-service';
import BalanceService from '../../src/service/balance-service';
import { CreateInvoiceParams } from '../../src/controller/request/invoice-request';
import { createTransactions } from './transaction-factory';
import { AppDataSource } from '../../src/database/app-data-source';
import Transaction from '../../src/entity/transactions/transaction';
import StripePaymentIntent from '../../src/entity/stripe/stripe-payment-intent';
import TerminalPayment from '../../src/entity/transactions/terminal/terminal-payment';
import DineroTransformer from '../../src/entity/transformer/dinero-transformer';

export async function createInvoiceWithTransfers(
  debtorId: number,
  creditorId: number,
  transactionCount: number,
) {
  const { transactions, total } = await createTransactions(debtorId, creditorId, transactionCount);

  const createInvoiceRequest: CreateInvoiceParams = {
    city: 'city',
    country: 'country',
    postalCode: 'postalCode',
    street: 'street',
    reference: 'BAC-41',
    byId: creditorId,
    addressee: 'Addressee',
    description: 'Description',
    forId: debtorId,
    date: new Date().toISOString(),
    transactionIDs: transactions.map((t) => t.tId),
    amount: {
      amount: total,
      currency: 'EUR',
      precision: 2,
    },
  };

  const creditorBalance = await new BalanceService().getBalance(creditorId);

  const creditor = await User.findOneOrFail({ where: { id: creditorId } });
  const invoice = await new InvoiceService().createInvoice(createInvoiceRequest, creditor);
  expect((await new BalanceService().getBalance(debtorId)).amount.amount).is.equal(0);
  expect((await new BalanceService().getBalance(creditorId)).amount.amount)
    .is.equal(creditorBalance.amount.amount);
  return invoice;
}

/**
 * Attach a paid card-terminal payment to a transaction.
 */
export async function markTransactionPaidByTerminal(
  transactionId: number,
  createdBy: User,
): Promise<TerminalPayment> {
  const transaction = await AppDataSource.manager.findOneByOrFail(Transaction, { id: transactionId });
  const stripePaymentIntent = await AppDataSource.manager.save(StripePaymentIntent, Object.assign(
    new StripePaymentIntent(),
    {
      stripeId: `FakeTerminalPaymentIntent_invoice_${transactionId}`,
      amount: DineroTransformer.Instance.from(100),
      paymentIntentStatuses: [],
    },
  ));
  return AppDataSource.manager.save(TerminalPayment, Object.assign(new TerminalPayment(), {
    stripePaymentIntent,
    finalTransaction: transaction,
    createdBy,
  }));
}
