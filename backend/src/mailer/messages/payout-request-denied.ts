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

import MailMessage, { Language, MailLanguageMap } from '../mail-message';
import MailContentBuilder from './mail-content-builder';
import { PayoutRequestDeniedOptions } from '../../notifications/notification-options';
import { escapeHtml } from '../../html/escape';
import getFinancialResponsible from '../financial-contact';

const contactHtml = (preposition: string) => {
  const address = getFinancialResponsible();
  return address ? ` ${preposition} <a href="mailto:${escapeHtml(address)}">${escapeHtml(address)}</a>` : '';
};

const contactText = (preposition: string) => {
  const address = getFinancialResponsible();
  return address ? ` ${preposition} ${address}` : '';
};

const payoutRequestDeniedDutch = new MailContentBuilder<PayoutRequestDeniedOptions>({
  getHTML: () => `
<p>Je uitbetalingsverzoek is afgewezen. Je SudoSOS-saldo is niet veranderd.</p>

<p>Heb je vragen? Neem dan contact op met de penningmeester van de BAr Commissie${contactHtml('via')}.</p>`,
  getSubject: 'Je uitbetalingsverzoek is afgewezen',
  getTitle: 'Uitbetaling afgewezen',
  getText: () => `
Je uitbetalingsverzoek is afgewezen. Je SudoSOS-saldo is niet veranderd.

Heb je vragen? Neem dan contact op met de penningmeester van de BAr Commissie${contactText('via')}.`,
});

const payoutRequestDeniedEnglish = new MailContentBuilder<PayoutRequestDeniedOptions>({
  getHTML: () => `
<p>Your payout request was denied. Your SudoSOS balance has not changed.</p>

<p>Do you have questions? Contact the Treasurer of the BAr Committee${contactHtml('at')}.</p>`,
  getSubject: 'Your payout request was denied',
  getTitle: 'Payout denied',
  getText: () => `
Your payout request was denied. Your SudoSOS balance has not changed.

Do you have questions? Contact the Treasurer of the BAr Committee${contactText('at')}.`,
});

const mailContents: MailLanguageMap<PayoutRequestDeniedOptions> = {
  [Language.DUTCH]: payoutRequestDeniedDutch,
  [Language.ENGLISH]: payoutRequestDeniedEnglish,
};

export default class PayoutRequestDenied extends MailMessage<PayoutRequestDeniedOptions> {
  public constructor(options: PayoutRequestDeniedOptions) {
    super(options, mailContents);
  }
}
