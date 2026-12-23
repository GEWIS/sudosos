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
 * This is the module page of the payment-request-created.
 *
 * @module internal/mailer
 */

import MailMessage, { Language, MailLanguageMap } from '../mail-message';
import MailContentBuilder from './mail-content-builder';
import { PaymentRequestCreatedOptions } from '../../notifications/notification-options';
import { escapeHtml } from '../../html/escape';

/**
 * The deadline in Dutch time, whatever timezone the server runs in.
 */
const formatExpiry = (expiresAt: Date, locale: string) => expiresAt.toLocaleString(locale, {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Amsterdam',
});

const paymentRequestCreatedDutch = new MailContentBuilder<PaymentRequestCreatedOptions>({
  getHTML: (context) => {
    const description = context.description?.trim();
    return `
<p>Er staat een betaalverzoek van <strong>${context.amount.toFormat()}</strong> voor je klaar in SudoSOS.</p>
${description ? `
<p>Omschrijving: ${escapeHtml(description)}</p>
` : ''}
<p><a href="${context.url}">Betaal ${context.amount.toFormat()}</a></p>

<p>Je hoeft hiervoor niet in te loggen. Betalen kan tot ${formatExpiry(context.expiresAt, 'nl-NL')}. Na betaling wordt het bedrag bijgeschreven op je SudoSOS-saldo.</p>`;
  },
  getSubject: (context) => `Betaalverzoek van ${context.amount.toFormat()} voor SudoSOS`,
  getTitle: 'Betaalverzoek',
  getText: (context) => {
    const description = context.description?.trim();
    return `
Er staat een betaalverzoek van ${context.amount.toFormat()} voor je klaar in SudoSOS.
${description ? `
Omschrijving: ${description}
` : ''}
Betaal via ${context.url}

Je hoeft hiervoor niet in te loggen. Betalen kan tot ${formatExpiry(context.expiresAt, 'nl-NL')}. Na betaling wordt het bedrag bijgeschreven op je SudoSOS-saldo.`;
  },
});

const paymentRequestCreatedEnglish = new MailContentBuilder<PaymentRequestCreatedOptions>({
  getHTML: (context) => {
    const description = context.description?.trim();
    return `
<p>There is a payment request of <strong>${context.amount.toFormat()}</strong> waiting for you in SudoSOS.</p>
${description ? `
<p>Description: ${escapeHtml(description)}</p>
` : ''}
<p><a href="${context.url}">Pay ${context.amount.toFormat()}</a></p>

<p>You do not need to sign in. You can pay until ${formatExpiry(context.expiresAt, 'en-GB')}. After payment, the amount is added to your SudoSOS balance.</p>`;
  },
  getSubject: (context) => `Payment request of ${context.amount.toFormat()} for SudoSOS`,
  getTitle: 'Payment request',
  getText: (context) => {
    const description = context.description?.trim();
    return `
There is a payment request of ${context.amount.toFormat()} waiting for you in SudoSOS.
${description ? `
Description: ${description}
` : ''}
Pay at ${context.url}

You do not need to sign in. You can pay until ${formatExpiry(context.expiresAt, 'en-GB')}. After payment, the amount is added to your SudoSOS balance.`;
  },
});

const mailContents: MailLanguageMap<PaymentRequestCreatedOptions> = {
  [Language.DUTCH]: paymentRequestCreatedDutch,
  [Language.ENGLISH]: paymentRequestCreatedEnglish,
};

export default class PaymentRequestCreated extends MailMessage<PaymentRequestCreatedOptions> {
  public constructor(options: PaymentRequestCreatedOptions) {
    super(options, mailContents);
  }
}
