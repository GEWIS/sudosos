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
import PaymentRequestCreated from '../../../../src/mailer/messages/payment-request-created';
import { Language } from '../../../../src/mailer/mail-message';
import { PaymentRequestCreatedOptions } from '../../../../src/notifications/notification-options';
import DineroTransformer from '../../../../src/entity/transformer/dinero-transformer';
import User from '../../../../src/entity/user/user';

describe('PaymentRequestCreatedTemplate', () => {
  const user = { firstName: 'Samuel', email: 'samuel@example.test' } as User;
  const url = 'https://sudosos.example.test/pay/0b0c1f6e-0000-4000-8000-000000000000';
  const amount = DineroTransformer.Instance.from(1840);
  const build = (description: string | null, language: Language) => new PaymentRequestCreated(
    new PaymentRequestCreatedOptions(url, amount, new Date('2026-07-01T21:30:00Z'), description),
  ).getOptions(user, language);

  [
    { language: Language.ENGLISH, label: 'Description:', deadline: /1 July 2026.*23:30/ },
    { language: Language.DUTCH, label: 'Omschrijving:', deadline: /1 juli 2026.*23:30/ },
  ].forEach(({ language, label, deadline }) => {
    it(`shows the amount, link, description and Dutch-time deadline in ${language}`, () => {
      const options = build('Drinks', language);

      expect(options.subject).to.include(amount.toFormat());
      expect(options.html).to.include(`href="${url}"`);
      [options.text, options.html].forEach((body) => {
        expect(body).to.include(url);
        expect(body).to.include(amount.toFormat());
        expect(body).to.include(`${label} Drinks`);
        expect(body).to.match(deadline);
      });
    });

    it(`leaves out the description when there is none in ${language}`, () => {
      for (const empty of [null, '   ']) {
        const options = build(empty, language);

        expect(options.text).to.not.include(label);
        expect(options.html).to.not.include(label);
      }
    });
  });

  it('escapes the description in the HTML body', () => {
    const options = build('<a href="https://evil.test">click</a>', Language.ENGLISH);

    expect(options.html).to.not.include('<a href="https://evil.test">');
    expect(options.html).to.include('&lt;a href=');
  });
});
