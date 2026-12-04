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
import { createTabReceiptPdf, ITabReceiptPdf } from '../../../src/html/tab-receipt.html';

describe('createTabReceiptPdf', () => {
  const params: ITabReceiptPdf = {
    reference: 'SDS-TAB-0007',
    paidAt: '30-11-2026',
    items: [
      { description: '<b>Beer</b>', qty: 10, unitPriceInclVat: 121, vatRate: 21 },
      { description: 'Cola', qty: 5, unitPriceInclVat: 109, vatRate: 9 },
      { description: 'Wine', qty: 1, unitPriceInclVat: 242, vatRate: 21 },
      { description: 'Crisps', qty: 1, unitPriceInclVat: 100, vatRate: 9 },
    ],
    totalPaid: 2097,
  };

  /** The cells of the VAT summary row for the given rate. */
  function vatRow(html: string, rate: string): string[] {
    const row = html.match(new RegExp(`<tr>\\s*<td[^>]*>${rate}</td>([\\s\\S]*?)</tr>`));
    expect(row, `VAT row ${rate}`).to.not.be.null;
    return Array.from(row![1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)).map((m) => m[1]);
  }

  it('groups the VAT per rate, derived from the inclusive totals and rounded to cents', () => {
    const html = createTabReceiptPdf(params);
    // 21%: 1210 + 242 = 1452 incl., of which 252 VAT.
    expect(vatRow(html, '21%')).to.deep.equal(['€12,00', '€2,52']);
    // 9%: 545 + 100 = 645 incl., 645 / 1.09 = 591.74, so 53 VAT.
    expect(vatRow(html, '9%')).to.deep.equal(['€5,92', '€0,53']);
    expect(vatRow(html, 'Total')).to.deep.equal(['', '€3,05']);
  });

  it('shows each line with its total and the amount paid', () => {
    const html = createTabReceiptPdf(params);
    expect(html).to.include('€12,10');
    expect(html).to.include('€20,97');
    expect(html).to.include(params.reference);
    expect(html).to.include(params.paidAt);
  });

  it('escapes product names', () => {
    const html = createTabReceiptPdf(params);
    expect(html).to.include('&lt;b&gt;Beer&lt;/b&gt;');
    expect(html).to.not.include('<b>Beer</b>');
  });
});
