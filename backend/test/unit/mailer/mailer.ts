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
import { DataSource } from 'typeorm';
import Mailer from '../../../src/mailer';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import HelloWorld from '../../../src/mailer/messages/hello-world';
import { Language } from '../../../src/mailer/mail-message';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import fs from 'fs';
import { sendMail } from '../../root-hooks';

describe('Mailer', () => {
  let ctx: {
    connection: DataSource,
    user: User,
    htmlMailTemplate: string,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const user = await User.save({
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      email: 'mail@example.com',
    } as User);

    const htmlMailTemplate = fs.readFileSync('./static/mailer/template.html').toString();

    ctx = { connection, user, htmlMailTemplate };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  it('should be a singleton', () => {
    const mailer = Mailer.getInstance();
    const mailer2 = Mailer.getInstance();
    expect(mailer).to.equal(mailer2);
  });

  const assertIncludesAll = (actual: string, substrings: string[]) => {
    substrings.forEach(sub => {
      expect(actual).to.include(sub, `Mail missing expected content: ${sub}`);
    });
  };

  it('should correctly render mail in English by default', async function () {
    const mailer = Mailer.getInstance();
    const template = new HelloWorld({ name: ctx.user.firstName });
    await mailer.send(ctx.user, template);

    expect(sendMail).to.have.been.calledOnce;
    const [jobData] = sendMail.firstCall.args;
    expect(jobData.to).to.equal(ctx.user.email);
    assertIncludesAll(jobData.html, [
      'Hello world!',         // <--- Check 'e' vs 'a'
      'Dear Admin,',
      'Hello world, Admin!',  // <--- Check 'e' vs 'a'
    ]);
  });

  it('should correctly render mail in Dutch', async function () {
    const mailer = Mailer.getInstance();
    await mailer.send(ctx.user, new HelloWorld({ name: ctx.user.firstName }), Language.DUTCH);

    expect(sendMail).to.have.been.calledOnce;
    const [jobData] = sendMail.firstCall.args;
    expect(jobData.to).to.equal(ctx.user.email);
    assertIncludesAll(jobData.html, [
      'Hallo wereld!',
      'Beste Admin,',
      'Hallo wereld, Admin!',
    ]);
  });

  it('should reject when invalid language is provided', async function () {
    const mailer = Mailer.getInstance();

    const promise = mailer.send(ctx.user, new HelloWorld({ name: ctx.user.firstName }), 'binary' as any);

    await expect(promise).to.eventually.be.rejected;
  });

  it('propagates SMTP rejection to the worker', async () => {
    sendMail.rejects(new Error('SMTP failed'));
    await expect(Mailer.getInstance().send(ctx.user, new HelloWorld({ name: ctx.user.firstName })))
      .to.eventually.be.rejectedWith('SMTP failed');
  });
});
