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

import WithManager from '../../src/database/with-manager';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../src/entity/authenticator/qr-authenticator';
import User from '../../src/entity/user/user';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import { getRandomDate } from './helpers';

export default class QRAuthenticatorSeeder extends WithManager {
  /**
   * Defines QR authenticators, assigning points of sale round-robin. Users are
   * only attached to confirmed authenticators; `expired` sets the expiry an hour
   * in the past.
   */
  public defineQRAuthenticators(
    count: number,
    status: QRAuthenticatorStatus,
    pointsOfSale: PointOfSale[],
    users?: User[],
    expired = false,
  ): QRAuthenticator[] {
    const authenticators: QRAuthenticator[] = [];
    const now = new Date();
    const expiresIn = process.env.QR_AUTHENTICATOR_EXPIRES_IN ? parseInt(process.env.QR_AUTHENTICATOR_EXPIRES_IN, 10) : 5 * 60 * 1000;

    for (let nr = 0; nr < count; nr += 1) {
      const authenticator = new QRAuthenticator();
      authenticator.pointOfSale = pointsOfSale[nr % pointsOfSale.length];

      if (expired) {
        authenticator.expiresAt = new Date(now.getTime() - 60 * 60 * 1000);
      } else {
        authenticator.expiresAt = new Date(now.getTime() + expiresIn);
      }

      if (status === QRAuthenticatorStatus.CONFIRMED && users && users.length > 0) {
        authenticator.user = users[nr % users.length];
        authenticator.confirmedAt = getRandomDate(
          new Date(now.getTime() - 10 * 60 * 1000), // Ten minutes ago
          now,
          nr,
        );
      } else {
        authenticator.user = null;
        authenticator.confirmedAt = null;
      }

      if (status === QRAuthenticatorStatus.CANCELLED) {
        authenticator.cancelled = true;
      }

      authenticators.push(authenticator);
    }
    return authenticators;
  }

  /**
   * Seeds a default dataset of QR authenticators and stores them in the database,
   * assigning points of sale round-robin and attaching optional users to the
   * confirmed authenticators.
   */
  public async seed(pointsOfSale: PointOfSale[], users?: User[]): Promise<QRAuthenticator[]> {
    const authenticators: QRAuthenticator[] = [];

    const pendingAuths = this.defineQRAuthenticators(5, QRAuthenticatorStatus.PENDING, pointsOfSale);
    authenticators.push(...pendingAuths);

    const confirmedAuths = this.defineQRAuthenticators(3, QRAuthenticatorStatus.CONFIRMED, pointsOfSale, users);
    authenticators.push(...confirmedAuths);

    const expiredAuths = this.defineQRAuthenticators(2, QRAuthenticatorStatus.EXPIRED, pointsOfSale, undefined, true);
    authenticators.push(...expiredAuths);

    const cancelledAuths = this.defineQRAuthenticators(2, QRAuthenticatorStatus.CANCELLED, pointsOfSale);
    authenticators.push(...cancelledAuths);

    await this.manager.save(QRAuthenticator, authenticators);

    return authenticators;
  }
}
