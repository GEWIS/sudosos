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
import User from '../../../../src/entity/user/user';
import PayoutRequestDenied from '../../../../src/mailer/messages/payout-request-denied';
import { Language } from '../../../../src/mailer/mail-message';
import { PayoutRequestDeniedOptions } from '../../../../src/notifications/notification-options';

describe('PayoutRequestDeniedTemplate', () => {
  const user = { firstName: 'Test', email: 'test@example.test' } as User;
  const build = (language: Language) => new PayoutRequestDenied(new PayoutRequestDeniedOptions())
    .getOptions(user, language);
  let originalFR: string | undefined;

  beforeAll(() => { originalFR = process.env.FINANCIAL_RESPONSIBLE; });
  afterEach(() => {
    if (originalFR === undefined) delete process.env.FINANCIAL_RESPONSIBLE;
    else process.env.FINANCIAL_RESPONSIBLE = originalFR;
  });

  [
    { language: Language.ENGLISH, unchanged: 'Your SudoSOS balance has not changed.', contact: 'Contact the Treasurer of the BAr Committee' },
    { language: Language.DUTCH, unchanged: 'Je SudoSOS-saldo is niet veranderd.', contact: 'contact op met de penningmeester van de BAr Commissie' },
  ].forEach(({ language, unchanged, contact }) => {
    it(`gives the financial contact address in ${language}`, () => {
      process.env.FINANCIAL_RESPONSIBLE = ' treasurer@example.test ';
      const { html, text } = build(language);
      expect(html).to.include(unchanged).and.include('<a href="mailto:treasurer@example.test">treasurer@example.test</a>.');
      expect(text).to.include(unchanged).and.include(' treasurer@example.test.');
    });

    it(`names the treasurer in ${language} when no address is configured`, () => {
      delete process.env.FINANCIAL_RESPONSIBLE;
      const { html, text } = build(language);
      expect(html).to.include(`${contact}.`);
      expect(text).to.include(`${contact}.`);
    });
  });

  it('escapes HTML characters in the financial contact address', () => {
    process.env.FINANCIAL_RESPONSIBLE = 'a"b<c>@example.test';
    const { html, text } = build(Language.ENGLISH);
    expect(html).to.include('<a href="mailto:a&quot;b&lt;c&gt;@example.test">a&quot;b&lt;c&gt;@example.test</a>.');
    expect(html).to.not.include('<c>');
    expect(text).to.include(' a"b<c>@example.test.');
  });
});
