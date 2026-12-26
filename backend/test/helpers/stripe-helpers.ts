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

import sinon from 'sinon';
import Stripe from 'stripe';
import { StripeFactory } from '../../src/service/stripe-service';

export interface StripeClientStubs {
  factory: sinon.SinonStub;
  paymentIntentsCreate: sinon.SinonStub;
  paymentIntentsCancel: sinon.SinonStub;
  paymentIntentsRetrieve: sinon.SinonStub;
  readersList: sinon.SinonStub;
  readersProcessPaymentIntent: sinon.SinonStub;
  readersCancelAction: sinon.SinonStub;
}

/**
 * Makes every `StripeService` built after this call use a fake Stripe client.
 *
 * Stub the factory rather than the SDK's resource prototypes: `stripe` lives in
 * `node_modules`, which `vi.resetModules()` does not reload, so prototype stubs
 * are shared with every other test file in the (non-isolated) worker.
 *
 * Unconfigured calls reject, so a test never reaches the real Stripe API.
 * Restore with `factory.restore()`.
 */
export function stubStripeClient(): StripeClientStubs {
  const notStubbed = (name: string) => sinon.stub().rejects(new Error(`Stripe ${name} is not stubbed in this test`));
  const stubs = {
    paymentIntentsCreate: notStubbed('paymentIntents.create'),
    paymentIntentsCancel: notStubbed('paymentIntents.cancel'),
    paymentIntentsRetrieve: notStubbed('paymentIntents.retrieve'),
    readersList: notStubbed('terminal.readers.list'),
    readersProcessPaymentIntent: notStubbed('terminal.readers.processPaymentIntent'),
    readersCancelAction: notStubbed('terminal.readers.cancelAction'),
  };
  const client = {
    paymentIntents: {
      create: stubs.paymentIntentsCreate,
      cancel: stubs.paymentIntentsCancel,
      retrieve: stubs.paymentIntentsRetrieve,
    },
    terminal: {
      readers: {
        list: stubs.readersList,
        processPaymentIntent: stubs.readersProcessPaymentIntent,
        cancelAction: stubs.readersCancelAction,
      },
    },
  } as unknown as Stripe;

  return { ...stubs, factory: sinon.stub(StripeFactory, 'create').returns(client) };
}
