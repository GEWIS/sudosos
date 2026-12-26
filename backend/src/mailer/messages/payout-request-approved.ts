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
import { PayoutRequestApprovedOptions } from '../../notifications/notification-options';

const accountClosedDutch = 'Je SudoSOS-account is nu gesloten, zoals je had gevraagd. Je kunt niet meer inloggen.';
const accountClosedEnglish = 'Your SudoSOS account is now closed, as you asked. You can no longer sign in.';

// SudoSOS does not know whether the bank transfer was made, so these texts never say that the
// money was sent or received.
const payoutRequestApprovedDutch = new MailContentBuilder<PayoutRequestApprovedOptions>({
  getHTML: (context) => `
<p>Je uitbetalingsverzoek is goedgekeurd. Er is <strong>${context.amount.toFormat()}</strong> van je SudoSOS-saldo afgeschreven.</p>

<p>De penningmeester van de BAr Commissie maakt dit bedrag handmatig over naar je bankrekening. Dit kan daarom een paar dagen duren.</p>${context.accountClosed ? `

<p>${accountClosedDutch}</p>` : ''}`,
  getSubject: 'Je uitbetalingsverzoek is goedgekeurd',
  getTitle: 'Uitbetaling goedgekeurd',
  getText: (context) => `
Je uitbetalingsverzoek is goedgekeurd. Er is ${context.amount.toFormat()} van je SudoSOS-saldo afgeschreven.

De penningmeester van de BAr Commissie maakt dit bedrag handmatig over naar je bankrekening. Dit kan daarom een paar dagen duren.${context.accountClosed ? `

${accountClosedDutch}` : ''}`,
});

const payoutRequestApprovedEnglish = new MailContentBuilder<PayoutRequestApprovedOptions>({
  getHTML: (context) => `
<p>Your payout request was approved. <strong>${context.amount.toFormat()}</strong> was taken off your SudoSOS balance.</p>

<p>The Treasurer of the BAr Committee transfers this amount to your bank account by hand, so it can take a few days.</p>${context.accountClosed ? `

<p>${accountClosedEnglish}</p>` : ''}`,
  getSubject: 'Your payout request was approved',
  getTitle: 'Payout approved',
  getText: (context) => `
Your payout request was approved. ${context.amount.toFormat()} was taken off your SudoSOS balance.

The Treasurer of the BAr Committee transfers this amount to your bank account by hand, so it can take a few days.${context.accountClosed ? `

${accountClosedEnglish}` : ''}`,
});

const mailContents: MailLanguageMap<PayoutRequestApprovedOptions> = {
  [Language.DUTCH]: payoutRequestApprovedDutch,
  [Language.ENGLISH]: payoutRequestApprovedEnglish,
};

export default class PayoutRequestApproved extends MailMessage<PayoutRequestApprovedOptions> {
  public constructor(options: PayoutRequestApprovedOptions) {
    super(options, mailContents);
  }
}
