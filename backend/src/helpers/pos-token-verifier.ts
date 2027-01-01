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
 * @module internal/helpers
 */

import { RequestWithToken } from '../middleware/token-middleware';
import ServerSettingsStore from '../server-settings/server-settings-store';

export default class POSTokenVerifier {
  /**
   * Verifies that the token in the request may be used for the given POS.
   * When `strictPosToken` is enabled, the token must have a matching `posId`.
   * Otherwise, a token without `posId` is accepted, and one with a `posId` must
   * still match.
   * @param req - The request containing the token to verify
   * @param posId - The POS identifier to verify against
   */
  public static async verify(req: RequestWithToken, posId: number): Promise<boolean> {
    const settingsStore = ServerSettingsStore.getInstance();
    const strictPosToken = settingsStore.getSetting('strictPosToken');

    if (strictPosToken) {
      if (!req.token.posId) {
        return false;
      }

      return req.token.posId === posId;
    } else {
      if (req.token.posId && req.token.posId !== posId) {
        return false;
      }
      return true;
    }
  }
}
