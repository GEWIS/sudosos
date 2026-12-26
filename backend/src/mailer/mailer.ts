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

import User from '../entity/user/user';
import MailMessage, { Language } from './mail-message';
import type { SendMailOptions } from 'nodemailer';
import createSMTPTransporter from './transporter';

export default class Mailer {
  private static instance: Mailer;

  private readonly transporter = createSMTPTransporter();

  static getInstance(): Mailer {
    this.instance ??= new Mailer();
    return this.instance;
  }

  async send<T>(
    to: User,
    template: MailMessage<T>,
    language: Language = Language.ENGLISH,
    extraOptions?: SendMailOptions,
  ): Promise<void> {
    await this.transporter.sendMail({
      ...template.getOptions(to, language),
      ...extraOptions,
      to: to.email,
    });
  }

  static close(): void {
    this.instance?.transporter.close();
    this.instance = undefined;
  }
}
