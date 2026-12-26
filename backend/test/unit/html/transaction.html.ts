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
import { BAC } from '../../../src/files/templates/bac-letterhead';
import { createTransactionPdf, ITransactionPdf } from '../../../src/html/transaction.html';

describe('transaction.html', () => {
  describe('createTransactionPdf', () => {
    it('should generate HTML for transaction with single item', () => {
      const options: ITransactionPdf = {
        transactionId: '123',
        fromUserFirstName: 'John',
        fromUserLastName: 'Doe',
        fromId: '1',
        createdByUserFirstName: 'Jane',
        createdByUserLastName: 'Smith',
        date: '01-01-2024',
        items: [
          {
            description: 'Test Product',
            qty: 2,
            unitExclVatCents: 83,
            unitVatCents: 17,
            vatRate: 21,
          },
        ],
      };

      const html = createTransactionPdf(options);

      expect(html).to.be.a('string');
      expect(html).to.include('Transaction PDF');
      expect(html).to.include('Transaction Info');
      expect(html).to.include('Transaction ID');
      expect(html).to.include('123');
      expect(html).to.include(BAC.email);
      expect(html).to.include('John Doe');
      expect(html).to.include('Jane Smith');
      expect(html).to.include('Test Product');
    });

    it('should escape user-controlled names and product descriptions', () => {
      const payload = '<img src="file:///etc/passwd">';
      const html = createTransactionPdf({
        transactionId: '1',
        fromUserFirstName: payload,
        fromUserLastName: 'Doe',
        fromId: '1',
        createdByUserFirstName: 'Jane',
        createdByUserLastName: payload,
        date: '01-01-2024',
        items: [{
          description: '<script>fetch(\'http://169.254.169.254/\')</script>',
          qty: 1,
          unitExclVatCents: 83,
          unitVatCents: 17,
          vatRate: 21,
        }],
      });

      expect(html).to.not.include(payload);
      expect(html).to.not.include('<script>fetch');
      expect(html).to.include('&lt;img src=&quot;file:///etc/passwd&quot;&gt;');
      expect(html).to.include('&lt;script&gt;fetch(&#39;http://169.254.169.254/&#39;)&lt;/script&gt;');
    });

    it('should generate HTML for transaction with multiple items and different VAT rates', () => {
      const options: ITransactionPdf = {
        transactionId: '456',
        fromUserFirstName: 'Alice',
        fromUserLastName: 'Brown',
        fromId: '2',
        createdByUserFirstName: 'Bob',
        createdByUserLastName: 'White',
        date: '15-03-2024',
        items: [
          {
            description: 'Product A',
            qty: 1,
            unitExclVatCents: 826,
            unitVatCents: 174,
            vatRate: 21,
          },
          {
            description: 'Product B',
            qty: 3,
            unitExclVatCents: 459,
            unitVatCents: 41,
            vatRate: 9,
          },
          {
            description: 'Product C',
            qty: 2,
            unitExclVatCents: 1653,
            unitVatCents: 347,
            vatRate: 21,
          },
        ],
      };

      const html = createTransactionPdf(options);

      expect(html).to.be.a('string');
      expect(html).to.include('Product A');
      expect(html).to.include('Product B');
      expect(html).to.include('Product C');
      expect(html).to.include('21%');
      expect(html).to.include('9%');
    });

    it('should total exactly what the buyer paid', () => {
      const html = createTransactionPdf({
        transactionId: '1',
        fromUserFirstName: 'John',
        fromUserLastName: 'Doe',
        fromId: '1',
        createdByUserFirstName: 'Jane',
        createdByUserLastName: 'Smith',
        date: '01-01-2024',
        // 24 x EUR 1.00. Taking 21% of the rounded total excluding VAT would give EUR 24.10.
        items: [{ description: 'Beer', qty: 24, unitExclVatCents: 83, unitVatCents: 17, vatRate: 21 }],
      });

      expect(html).to.match(/Subtotal excl\.<\/td>\s*<td>€\s*19,92</);
      expect(html).to.match(/Total<\/td>\s*<td[^>]*><\/td>\s*<td[^>]*>€\s*4,08</);
      expect(html).to.match(/Total incl\.<\/td>\s*<td>€\s*24,00</);
    });

    it('should calculate VAT groups correctly', () => {
      const options: ITransactionPdf = {
        transactionId: '789',
        fromUserFirstName: 'Test',
        fromUserLastName: 'User',
        fromId: '3',
        createdByUserFirstName: 'Admin',
        createdByUserLastName: 'User',
        date: '01-01-2024',
        items: [
          {
            description: 'Item 1',
            qty: 1,
            unitExclVatCents: 826,
            unitVatCents: 174,
            vatRate: 21,
          },
          {
            description: 'Item 2',
            qty: 1,
            unitExclVatCents: 826,
            unitVatCents: 174,
            vatRate: 21,
          },
        ],
      };

      const html = createTransactionPdf(options);

      expect(html).to.be.a('string');
      expect(html).to.include('21%');
    });

    it('should handle empty items array', () => {
      const options: ITransactionPdf = {
        transactionId: '999',
        fromUserFirstName: 'Empty',
        fromUserLastName: 'Cart',
        fromId: '4',
        createdByUserFirstName: 'System',
        createdByUserLastName: 'User',
        date: '01-01-2024',
        items: [],
      };

      const html = createTransactionPdf(options);

      expect(html).to.be.a('string');
      // With no items, subtotal and totals render as zero.
      expect(html).to.include('0,00');
    });

    it('should format currency correctly in Dutch locale', () => {
      const options: ITransactionPdf = {
        transactionId: '100',
        fromUserFirstName: 'Currency',
        fromUserLastName: 'Test',
        fromId: '5',
        createdByUserFirstName: 'Test',
        createdByUserLastName: 'User',
        date: '01-01-2024',
        items: [
          {
            description: 'Expensive Item',
            qty: 1,
            unitExclVatCents: 102030,
            unitVatCents: 21426,
            vatRate: 21,
          },
        ],
      };

      const html = createTransactionPdf(options);

      expect(html).to.be.a('string');
      expect(html).to.include('€');
    });
  });
});
