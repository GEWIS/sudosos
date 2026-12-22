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

import { createBasePdf } from './base.html';
import { escapeHtml } from './escape';

export interface ITransactionItem {
  description: string;
  qty: number;
  /** Price of one unit excluding VAT, in cents. */
  unitExclVatCents: number;
  /** VAT on one unit, in cents. */
  unitVatCents: number;
  vatRate: number;
}

export interface ITransactionPdf {
  transactionId: string;
  fromUserFirstName: string;
  fromUserLastName: string;
  fromId: string;
  createdByUserFirstName: string;
  createdByUserLastName: string;
  date: string;
  items: ITransactionItem[];
}

const nlCurrencyFormatter = new Intl.NumberFormat('nl-NL', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCentsNl(cents: number) {
  return nlCurrencyFormatter.format(cents / 100).replace(/\u00A0/g, '');
}

export function createTransactionPdf(options: ITransactionPdf): string {
  const vatGroups = new Map<number, { base: number; vat: number }>();
  let subtotalExcl = 0;
  let totalVat = 0;

  const itemsHtml = options.items.map(item => {
    const qty = item.qty;
    const baseTotal = item.unitExclVatCents * qty;
    const vatTotal = item.unitVatCents * qty;

    subtotalExcl += baseTotal;
    totalVat += vatTotal;

    const group = vatGroups.get(item.vatRate) ?? { base: 0, vat: 0 };
    group.base += baseTotal;
    group.vat += vatTotal;
    vatGroups.set(item.vatRate, group);

    return `
      <tr>
        <td>${escapeHtml(item.description)}</td>
        <td class="qty">${qty}</td>
        <td class="price">${formatCentsNl(item.unitExclVatCents)}</td>
        <td>${item.vatRate}%</td>
        <td class="total">${formatCentsNl(baseTotal + vatTotal)}</td>
      </tr>
    `;
  }).join('');

  const meta = `
    <div class="card">
      <h3>From</h3>
      <p>${escapeHtml(options.fromUserFirstName)} ${escapeHtml(options.fromUserLastName)}</p>
      <div class="small">User ID: ${escapeHtml(options.fromId)}</div>
    </div>
    <div class="card">
      <h3>Created by</h3>
      <p>${escapeHtml(options.createdByUserFirstName)} ${escapeHtml(options.createdByUserLastName)}</p>
      <div class="small">Date: ${escapeHtml(options.date)}</div>
    </div>
  `;

  const details = `
  <table class="items">
    <thead>
      <tr>
        <td>Description</td>
        <td class="qty">Qty</td>
        <td>Unit price</td>
        <td>VAT</td>
        <td>Total</td>
      </tr>
    </thead>
    <tbody>${itemsHtml}</tbody>
  </table>

  <div class="summary" style="margin-top:1em; text-align:right; break-inside:avoid; page-break-inside:avoid;">
    <table style="margin-left:auto;text-align:right">
      <tr>
        <td>Subtotal excl.</td>
        <td>${formatCentsNl(subtotalExcl)}</td>
      </tr>
    </table>

    <table style="margin-left:auto;text-align:right;margin-top:1.5em;border-collapse:collapse;">
      <thead>
        <tr>
          <th style="padding:0.5em 1em;">VAT</th>
          <th style="padding:0.5em 1em;">Over</th>
          <th style="padding:0.5em 1em;">EUR</th>
        </tr>
      </thead>
      <tbody>
        ${Array.from(vatGroups.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([rate, { base, vat }]) => `
            <tr>
              <td style="padding: 0.5em 1em;">${rate}%</td>
              <td style="padding: 0.5em 1em;">${formatCentsNl(base)}</td>
              <td style="padding: 0.5em 1em;">${formatCentsNl(vat)}</td>
            </tr>
          `).join('')}
        <tr>
          <td style="padding: 0.5em 1em;">Total</td>
          <td style="padding: 0.5em 1em;"></td>
          <td style="padding: 0.5em 1em;">${formatCentsNl(totalVat)}</td>
        </tr>
      </tbody>
    </table>

    <table style="margin-left:auto;text-align:right;margin-top:0.5em;font-weight:bold">
      <tr>
        <td>Total incl.</td>
        <td>${formatCentsNl(subtotalExcl + totalVat)}</td>
      </tr>
    </table>
  </div>
`;

  return createBasePdf({
    pageTitle: 'Transaction PDF',
    headerTitle: 'Transaction Info',
    headerRightTitle: 'Transaction ID',
    headerRightSub: escapeHtml(options.transactionId),
    meta,
    details,
  });
}

