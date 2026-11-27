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
 * This is the module page of borrel-mode helpers.
 *
 * @module internal/helpers
 */

import { Response } from 'express';
import { RequestWithToken } from '../middleware/token-middleware';
import User, { UserType } from '../entity/user/user';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import PointOfSaleService from '../service/point-of-sale-service';
import UserService from '../service/user-service';

/**
 * Whether the point of sale that the given `POINT_OF_SALE` user belongs to
 * is in borrel mode: its current revision does not make people log in.
 * @param posUserId - ID of the point of sale's own user.
 */
export async function isBorrelModePos(posUserId: number): Promise<boolean> {
  const user = await User.findOne(UserService.getOptions({ id: posUserId, allowPos: true }));
  const pointOfSaleId = user?.pointOfSale?.id;
  if (pointOfSaleId === undefined) return false;
  // The service's filter picks the current revision and leaves out deleted points of sale.
  const revision = await PointOfSaleRevision.findOne(await PointOfSaleService.getOptions({ pointOfSaleId }));
  return revision?.useAuthentication === false;
}

/**
 * Respond with 403 when the request comes from a `POINT_OF_SALE` token whose
 * point of sale is not in borrel mode. Tabs only exist at borrel-mode tills.
 */
export async function rejectIfNonBorrelPos(
  req: RequestWithToken, res: Response, message: string,
): Promise<boolean> {
  if (req.token.user.type === UserType.POINT_OF_SALE
    && !(await isBorrelModePos(req.token.user.id))) {
    res.status(403).json(message);
    return true;
  }
  return false;
}
