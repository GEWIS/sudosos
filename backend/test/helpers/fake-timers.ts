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

import { SinonFakeTimers } from 'sinon';

/**
 * Jumps from one faked timer to the next until the promise settles, so nothing really waits.
 * Database calls keep working, as long as only `setTimeout`, `clearTimeout` and `Date` are faked.
 */
export async function finishWithFakeTimers<T>(clock: SinonFakeTimers, promise: Promise<T>): Promise<T> {
  let settled = false;
  const settle = () => { settled = true; };
  promise.then(settle, settle);
  while (!settled) await clock.nextAsync();
  return promise;
}
