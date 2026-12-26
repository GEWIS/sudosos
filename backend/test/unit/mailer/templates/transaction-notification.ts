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
import Dinero from 'dinero.js';
import TransactionNotification from '../../../../src/mailer/messages/transaction-notification';
import { Language } from '../../../../src/mailer/mail-message';
import User from '../../../../src/entity/user/user';
import { TransactionResponse } from '../../../../src/controller/response/transaction-response';
import { TransactionNotificationOptions } from '../../../../src/notifications/notification-options';

describe('TransactionNotificationTemplate', () => {
  const productName = '<img src=x onerror=alert(1)>';
  const price = { amount: 150, currency: 'EUR', precision: 2 };
  const transaction = {
    from: { id: 1 },
    createdBy: { id: 1 },
    totalPriceInclVat: price,
    subTransactions: [{
      subTransactionRows: [{
        amount: 1,
        product: { name: productName, priceInclVat: price },
        totalPriceInclVat: price,
      }],
    }],
  } as unknown as TransactionResponse;
  const to = { firstName: '<b>Mallory</b>', email: 'test@example.com' } as User;

  for (const language of [Language.ENGLISH, Language.DUTCH]) {
    it(`should escape user content in the ${language} HTML body`, () => {
      const options = new TransactionNotification(
        new TransactionNotificationOptions(transaction, Dinero({ amount: 1000, currency: 'EUR' })),
      ).getOptions(to, language);

      expect(options.html).to.not.include(productName);
      expect(options.html).to.include('&lt;img src=x onerror=alert(1)&gt;');
      expect(options.html).to.not.include('<b>Mallory</b>');
      expect(options.html).to.include('&lt;b&gt;Mallory&lt;/b&gt;');
    });

    it(`should not put HTML in the ${language} text body`, () => {
      const options = new TransactionNotification(
        new TransactionNotificationOptions(transaction, Dinero({ amount: 1000, currency: 'EUR' })),
      ).getOptions(to, language);

      expect(options.text).to.not.include('<table');
      expect(options.text).to.not.include('<td>');
      expect(options.text).to.include(`1 x ${productName}`);
    });
  }
});
