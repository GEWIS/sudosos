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
 * This is the module page of the authentication-qr-response.
 *
 * @module authentication
 */

import { z } from 'zod';
import { QRAuthenticatorStatus } from '../../entity/authenticator/qr-authenticator';

export const QRCodeResponse = z.object({
  sessionId: z.string().meta({ description: 'The session ID' }),
  qrCodeUrl: z.string().meta({ description: 'The QR code URL' }),
  expiresAt: z.string().meta({ description: 'The expiry date of the QR code' }),
}).meta({ id: 'QRCodeResponse' });
export type QRCodeResponse = z.infer<typeof QRCodeResponse>;

export const QRPointOfSaleResponse = z.object({
  id: z.int().meta({ description: 'The ID of the point of sale' }),
  name: z.string().meta({ description: 'The current name of the point of sale' }),
}).meta({ id: 'QRPointOfSaleResponse', description: 'The point of sale that requested a QR session, shown to the user before confirming.' });
export type QRPointOfSaleResponse = z.infer<typeof QRPointOfSaleResponse>;

export const QRStatusResponse = z.object({
  status: z.enum(QRAuthenticatorStatus).meta({ description: 'The status of the QR code' }),
  expiresAt: z.string().meta({ description: 'When the session expires' }),
  pointOfSale: QRPointOfSaleResponse.meta({ description: 'The point of sale that requested the session' }),
}).meta({ id: 'QRStatusResponse' });
export type QRStatusResponse = z.infer<typeof QRStatusResponse>;
