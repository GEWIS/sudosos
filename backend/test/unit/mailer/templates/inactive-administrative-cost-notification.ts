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
import dinero from 'dinero.js';
import InactiveAdministrativeCostNotification from '../../../../src/mailer/messages/inactive-administrative-cost-notification';
import { Language } from '../../../../src/mailer/mail-message';
import { InactiveAdministrativeCostNotificationOptions } from '../../../../src/notifications/notification-options';
import User from '../../../../src/entity/user/user';

describe('InactiveAdministrativeCostNotificationTemplate', () => {
  const user = { firstName: 'Samuel', email: 'samuel@example.test' } as User;
  const administrativeCostValue = dinero({ amount: 1000 });
  const currentUserBalance = dinero({ amount: 2500 });
  const opts = new InactiveAdministrativeCostNotificationOptions(administrativeCostValue, currentUserBalance, true);

  it('builds an English email with the formatted amount exactly once and no misleading currency word', () => {
    const options = new InactiveAdministrativeCostNotification(opts).getOptions(user, Language.ENGLISH);
    expect(options.html).to.include(administrativeCostValue.toFormat());
    expect(options.text).to.include(administrativeCostValue.toFormat());
    expect(options.html).to.not.include('euros');
    expect(options.text).to.not.include('euros');
  });

  [
    {
      language: Language.ENGLISH,
      topUp: 'Make a transaction or top up your balance in SudoSOS within the next year.',
      payout: 'ask the Treasurer of the BAr Committee',
    },
    {
      language: Language.DUTCH,
      topUp: 'Doe dan binnen een jaar een transactie of waardeer je saldo op in SudoSOS.',
      payout: 'aan de penningmeester van de BAr Commissie',
    },
  ].forEach(({ language, topUp, payout }) => {
    it(`tells only an inactive account to ask for a payout in the ${language} email`, () => {
      const inactiveOpts = new InactiveAdministrativeCostNotificationOptions(administrativeCostValue, currentUserBalance, false);
      const active = new InactiveAdministrativeCostNotification(opts).getOptions(user, language);
      const inactive = new InactiveAdministrativeCostNotification(inactiveOpts).getOptions(user, language);
      for (const format of ['html', 'text'] as const) {
        expect(active[format]).to.include(topUp).and.not.include(payout);
        expect(inactive[format]).to.include(payout).and.not.include(topUp);
      }
    });
  });

  it('builds a Dutch email with the formatted amount exactly once and no misleading currency word', () => {
    const options = new InactiveAdministrativeCostNotification(opts).getOptions(user, Language.DUTCH);
    expect(options.html).to.include(administrativeCostValue.toFormat());
    expect(options.text).to.include(administrativeCostValue.toFormat());
    expect(options.html).to.not.include('euro van');
    expect(options.text).to.not.include('euro van');
  });
});
