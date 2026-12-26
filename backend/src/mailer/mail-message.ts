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

import type { SendMailOptions } from 'nodemailer';
import MailContentBuilder from './messages/mail-content-builder';
import MailBodyGenerator from './mail-body-generator';
import User from '../entity/user/user';
import Config from '../config';
import { InvalidInputError } from '../errors';

export enum Language {
  DUTCH = 'nl-NL',
  ENGLISH = 'en-US',
}

export type MailLanguageMap<T> = {
  [key in Language]: MailContentBuilder<T>;
};

export default class MailMessage<T> {
  protected baseMailOptions: SendMailOptions = {
    from: Config.get().smtp.from,
  };

  protected contentOptions: T;

  protected mailContents: MailLanguageMap<T>;

  public constructor(options: T, mailContents: MailLanguageMap<T>) {
    this.contentOptions = options;
    this.mailContents = mailContents;
  }

  /**
   * Builds the send options with the rendered body for the given user and language.
   * @throws InvalidInputError when no mail content exists for the language.
   */
  getOptions(to: User, language: Language): SendMailOptions {
    if (this.mailContents[language] === undefined) throw new InvalidInputError(`Unknown language: ${language}`);

    const { text, html, subject } = new MailBodyGenerator(language)
      .getContents(this.mailContents, this.contentOptions, to);

    return {
      ...this.baseMailOptions,
      to: to.email,
      text,
      html,
      subject,
    };
  }
}
