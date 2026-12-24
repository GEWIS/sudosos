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
 * @module authentication
 */

import { TillPairingSessionStatus } from '../../entity/authenticator/till-pairing-session';

/**
 * The response when a till starts a pairing session. The device secret and code are only sent
 * here, to the till itself.
 * @typedef {object} TillPairingSessionResponse
 * @property {string} sessionId.required - The pairing session ID
 * @property {string} deviceSecret.required - The secret the till uses to claim its token
 * @property {string} code.required - The six-character code shown on the till
 * @property {string} pairUrl.required - The wallet link to approve this session
 * @property {string} expiresAt.required - When the pairing session expires
 */
export interface TillPairingSessionResponse {
  sessionId: string;
  deviceSecret: string;
  code: string;
  pairUrl: string;
  expiresAt: string;
}

/**
 * The response while the till waits for approval.
 * @typedef {object} TillPairingPendingResponse
 * @property {string} status.required - enum:PENDING - The pairing session is still waiting for approval
 * @property {string} expiresAt.required - When the pairing session expires
 */
export interface TillPairingPendingResponse {
  status: TillPairingSessionStatus.PENDING;
  expiresAt: string;
}
