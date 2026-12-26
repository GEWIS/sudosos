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

/**
 * This is the module page of the vat helper.
 *
 * @module helpers
 */

export interface VatSplit {
  exclVat: number;
  vat: number;
}

/**
 * Splits an amount including VAT into its amount excluding VAT and its VAT, in whole cents.
 * The two always add up to `inclVat`.
 *
 * For products, split the price of one unit and multiply the result by the quantity. Splitting
 * the total of a line gives different cents.
 *
 * Issued invoices, seller payouts and the fine and administrative cost reports were made with
 * this formula, so changing it changes their amounts. `ReportService.addSelectTotals` holds the
 * same formula in SQL.
 * @param inclVat - The amount including VAT, in cents
 * @param percentage - The VAT percentage, such as 21
 */
export function splitVat(inclVat: number, percentage: number): VatSplit {
  const exclVat = Math.round(inclVat / (1 + percentage / 100));
  return { exclVat, vat: inclVat - exclVat };
}
