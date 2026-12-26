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
import { ChangedEmailOptions } from '../../notifications/notification-options';
import { financialContactHtml, financialContactText } from '../financial-contact';

// This goes to the old address, which may belong to someone else by now, so it does not name the new one.
const changedEmailDutch = new MailContentBuilder<ChangedEmailOptions>({
  getHTML: () => `
<p>Het e-mailadres van je account in SudoSOS is zojuist veranderd. Vanaf nu log je in met het nieuwe adres en krijg je op dit adres geen e-mails meer van SudoSOS.</p>

<p>Heb je dit niet zelf gedaan of aangevraagd? Neem dan direct contact op met de penningmeester van de BAr Commissie${financialContactHtml('via')}.</p>`,
  getSubject: 'Je e-mailadres is veranderd',
  getTitle: 'E-mailadres gewijzigd',
  getText: () => `
Het e-mailadres van je account in SudoSOS is zojuist veranderd. Vanaf nu log je in met het nieuwe adres en krijg je op dit adres geen e-mails meer van SudoSOS.

Heb je dit niet zelf gedaan of aangevraagd? Neem dan direct contact op met de penningmeester van de BAr Commissie${financialContactText('via')}.`,
});

const changedEmailEnglish = new MailContentBuilder<ChangedEmailOptions>({
  getHTML: () => `
<p>The email address of your account in SudoSOS has just been changed. From now on you sign in with the new address, and SudoSOS no longer sends emails to this one.</p>

<p>Did you not do this or ask for it? Then contact the Treasurer of the BAr Committee right away${financialContactHtml('via')}.</p>`,
  getSubject: 'Your email address has changed',
  getTitle: 'Email address changed',
  getText: () => `
The email address of your account in SudoSOS has just been changed. From now on you sign in with the new address, and SudoSOS no longer sends emails to this one.

Did you not do this or ask for it? Then contact the Treasurer of the BAr Committee right away${financialContactText('via')}.`,
});

const mailContents: MailLanguageMap<ChangedEmailOptions> = {
  [Language.DUTCH]: changedEmailDutch,
  [Language.ENGLISH]: changedEmailEnglish,
};

export default class ChangedEmail extends MailMessage<ChangedEmailOptions> {
  public constructor(options: ChangedEmailOptions) {
    super(options, mailContents);
  }
}
