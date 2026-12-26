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
 * Builds emails from the templates in `src/mailer/messages/` and sends them over SMTP. With a Redis
 * connection, the `Mailer` queues each email and the mail worker sends it, with up to five attempts.
 * Without Redis, it sends the email directly and does not retry.
 *
 * To notify a user, use the `Notifier` in `src/notifications/`. It applies the preferences of the user.
 *
 * @module internal/mailer
 * @mergeTarget
 */

export { default } from './mailer';
export * from './messages';
