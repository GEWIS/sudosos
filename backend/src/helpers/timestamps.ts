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
 * @module helpers
 */

import Config from '../config';

/**
 * Parses a UTC date string, with or without the trailing `Z`. A `Date` is returned as is.
 */
export function utcToDate(date: string | Date): Date {
  if (date instanceof Date) return date;
  let d = date.replace(' ', 'T');
  if (d.charAt(d.length - 1) !== 'Z') {
    d += 'Z';
  }
  return new Date(d);
}

/**
 * Pads the integer to the given number of digits with leading zeroes.
 */
function ts(i: number, pad = 2): string {
  return i.toString().padStart(pad, '0');
}

/**
 * Formats the date as a MySQL datetime in UTC (`YYYY-MM-DD HH:mm:ss.SSS`).
 */
export function toUTCMySQLString(date: Date): string {
  return date.toJSON().slice(0, 19)
    .replace('T', ' ') + '.' + ts(date.getMilliseconds(), 3);
}

/**
 * Formats the date as a MySQL datetime in the local timezone
 * (`YYYY-MM-DD HH:mm:ss.SSS`).
 */
export function toLocalMySQLString(date: Date): string {
  return `${date.getFullYear()}-${ts(date.getMonth() + 1)}-${ts(date.getDate())} ${ts(date.getHours())}:${ts(date.getMinutes())}:${ts(date.getSeconds())}.${ts(date.getMilliseconds(), 3)}`;
}

/**
 * Formats the date as a MySQL datetime: UTC when the database is SQLite, local
 * time otherwise.
 */
export function toMySQLString(date: Date): string {
  return Config.get().database.isSqlite ? toUTCMySQLString(date) : toLocalMySQLString(date);
}

/**
 * Formats the day of the date in Dutch notation (`31-3-2026`) and Dutch time,
 * whatever timezone the server runs in.
 */
export function formatDutchDate(date: Date): string {
  return date.toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam' });
}

const DUTCH_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit',
});

/**
 * Returns the day of the date in Dutch time (`YYYY-MM-DD`), whatever timezone the server runs in.
 */
export function toDutchDay(date: Date): string {
  return DUTCH_DAY.format(date);
}

/**
 * Formats the last day that falls in a period with the given exclusive end, like
 * `formatDutchDate`. A period that ends at midnight does not include the day that starts then.
 */
export function formatLastIncludedDutchDate(exclusiveEnd: Date): string {
  return formatDutchDate(new Date(exclusiveEnd.getTime() - 1));
}
