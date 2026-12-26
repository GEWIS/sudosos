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
import sinon from 'sinon';
import { EmailChannel } from '../../../src/notifications/channels/mail-channel';
import UserSettingsStore from '../../../src/user-settings/user-settings-store';
import Mailer from '../../../src/mailer';
import MailMessage, { Language } from '../../../src/mailer/mail-message';
import User from '../../../src/entity/user/user';
import UserSetting from '../../../src/entity/user-setting';
import { EmailTemplate } from '../../../src/notifications/notification-types';

describe('EmailChannel', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('should send mail in Dutch when the user language setting is nl-NL', async () => {
    sinon.stub(UserSetting, 'getRepository').returns({ findOne: sinon.stub() } as any);
    const getSettingStub = sinon.stub(UserSettingsStore.prototype, 'getSetting').resolves('nl-NL');
    const sendStub = sinon.stub().resolves();
    sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as unknown as Mailer);

    const user = { id: 42 } as User;
    const message = {} as MailMessage<EmailTemplate<any>>;

    await new EmailChannel().send(user, message);

    expect(getSettingStub.calledOnceWithExactly(42, 'language')).to.be.true;
    expect(sendStub.calledOnceWithExactly(user, message, Language.DUTCH)).to.be.true;
  });

  it('should default to English when no Dutch language setting is stored', async () => {
    sinon.stub(UserSetting, 'getRepository').returns({ findOne: sinon.stub() } as any);
    sinon.stub(UserSettingsStore.prototype, 'getSetting').resolves(undefined);
    const sendStub = sinon.stub().resolves();
    sinon.stub(Mailer, 'getInstance').returns({ send: sendStub } as unknown as Mailer);

    const user = { id: 43 } as User;
    const message = {} as MailMessage<EmailTemplate<any>>;

    await new EmailChannel().send(user, message);

    expect(sendStub.calledOnceWithExactly(user, message, Language.ENGLISH)).to.be.true;
  });
});
