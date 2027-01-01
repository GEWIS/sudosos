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
 * @module internal/middleware
 */

import { NextFunction, RequestHandler, Response } from 'express';
import { RequestWithToken } from './token-middleware';
import { UserType } from '../entity/user/user';
import { RestrictionErrorResponse, sendError } from '../controller/response/error-response';

/**
 * Refuses requests made with an API key. Mount it on the paths that hand out tokens or keys: some
 * of those only check that the caller is signed in, so a key could use them to outlive itself.
 */
export default class RefuseApiKeyMiddleware {
  public handle(req: RequestWithToken, res: Response, next: NextFunction): void {
    if (req.token.user.type === UserType.API_KEY) {
      sendError<RestrictionErrorResponse>(res, 403, 'API_KEY_FORBIDDEN', 'This endpoint cannot be used with an API key.');
      return;
    }
    next();
  }

  public getMiddleware(): RequestHandler {
    return this.handle.bind(this);
  }
}
