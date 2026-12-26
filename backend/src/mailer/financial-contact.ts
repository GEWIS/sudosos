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
 * @module internal/mailer
 */

import Config from '../config';
import { escapeHtml } from '../html/escape';

/**
 * The address that mails give for questions about money.
 * @returns `undefined` if none is configured, so a mail can name the treasurer without an address.
 */
export default function getFinancialResponsible(): string | undefined {
  return Config.get().mail.financialResponsible?.trim() || undefined;
}

/**
 * The address as a link, to put right after the name of the treasurer in the HTML of a mail.
 * @param preposition - The word before the address, such as "via".
 * @returns An empty string if no address is configured.
 */
export function financialContactHtml(preposition: string): string {
  const address = getFinancialResponsible();
  return address ? ` ${preposition} <a href="mailto:${escapeHtml(address)}">${escapeHtml(address)}</a>` : '';
}

/**
 * The same as {@link financialContactHtml}, for the plain text of a mail.
 */
export function financialContactText(preposition: string): string {
  const address = getFinancialResponsible();
  return address ? ` ${preposition} ${address}` : '';
}
