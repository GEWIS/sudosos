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
 * @module balance
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import User from '../entity/user/user';
import UserService from '../service/user-service';
import BalanceService, { asBalanceOrderColumn, GetBalanceParameters } from '../service/balance-service';
import UserController from './user-controller';
import { asArrayOfUserTypes, asBoolean, asDate, asDinero } from '../helpers/validators';
import { asOrderingDirection } from '../helpers/ordering';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import {
  BalanceErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';

/**
 * Controller for the `balance` module. All endpoints are reads -- you cannot mutate a balance
 * directly; record a transaction or a transfer and the next read picks it up. See the
 * {@link balance | module page} for how balances are computed.
 */
export default class BalanceController extends BaseController {
  private logger: Logger = log4js.getLogger('BalanceController');

  /**
   * Creates a new balance controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'own', 'Balance', ['*']),
          handler: this.getOwnBalance.bind(this),
        },
      },
      '/all': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Balance', ['*']),
          handler: this.getAllBalances.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', UserController.getRelation(req), 'Balance', ['*']),
          handler: this.getBalance.bind(this),
          // The POS shows the logged-in buyer's balance, fetched with that
          // buyer's lesser (posId) token for their own account.
          restrictions: { lesser: true, own: true },
        },
      },
      '/summary': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Balance', ['*']),
          handler: this.calculateTotalBalances.bind(this),
        },
      },
    };
  }

  /**
   * GET /balances
   * @summary Get balance of the current user
   * @operationId getBalances
   * @tags balance - Operations of balance controller
   * @security JWT
   * @return {BalanceResponse} 200 - The requested user's balance
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  // eslint-disable-next-line class-methods-use-this
  private async getOwnBalance(req: RequestWithToken, res: Response): Promise<void> {
    try {
      res.json(await new BalanceService().getBalance(req.token.user.id));
    } catch (error) {
      this.logger.error('balance.get_own.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /balances/all
   * @summary Get balance of all users
   * @operationId getAllBalance
   * @tags balance - Operations of balance controller
   * @security JWT
   * @param {string} date.query - Timestamp to get balances for
   * @param {integer} minBalance.query - Minimum balance
   * @param {integer} maxBalance.query - Maximum balance
   * @param {boolean} hasFine.query - Only users with(out) fines
   * @param {integer} minFine.query - Minimum fine
   * @param {integer} maxFine.query - Maximum fine
   * @param {Array<UserType>} userTypes.query - Filter based on user type.
   * @param {string} orderBy.query - Column to order balance by - eg: id,amount
   * @param {string} orderDirection.query - enum:ASC,DESC - Order direction
   * @param {boolean} allowDeleted.query - Whether to include deleted users
   * @param {boolean} inactive.query - Whether to only return inactive users
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination)
   * @return {PaginatedBalanceResponse} 200 - The requested user's balance
   * @return {BalanceErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async getAllBalances(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('balance.list');

    let params: GetBalanceParameters;
    let take;
    let skip;
    try {
      params = {
        date: asDate(req.query.date),
        minBalance: asDinero(req.query.minBalance),
        maxBalance: asDinero(req.query.maxBalance),
        hasFine: asBoolean(req.query.hasFine),
        minFine: asDinero(req.query.minFine),
        maxFine: asDinero(req.query.maxFine),
        userTypes: asArrayOfUserTypes(req.query.userTypes),
        orderBy: asBalanceOrderColumn(req.query.orderBy),
        orderDirection: asOrderingDirection(req.query.orderDirection),
        allowDeleted: asBoolean(req.query.allowDeleted),
        inactive: asBoolean(req.query.inactive),
      };
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (error) {
      sendError<BalanceErrorResponse>(res, 400, 'INVALID_FILTER', error.message);
      return;
    }

    try {
      const [records, count] = await new BalanceService().getBalances(params, { take, skip });
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('balance.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /balances/{id}
   * @summary Retrieves the requested balance
   * @operationId getBalanceId
   * @tags balance - Operations of balance controller
   * @param {integer} id.path.required - The id of the user for which the saldo is requested
   * @security JWT
   * @return {BalanceResponse} 200 - The requested user's balance
   * @return {BalanceErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async getBalance(req: RequestWithToken, res: Response): Promise<void> {
    try {
      const userId = Number.parseInt(req.params.id, 10);
      // Include deleted users so admins can audit closed accounts
      const user = await User.findOne(UserService.getOptions({ id: userId, allowDeleted: true }));
      if (user) {
        const balance = await new BalanceService().getBalance(userId);
        if (balance) {
          res.json(balance);
          return;
        }
      }
      sendError<BalanceErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
    } catch (error) {
      const id = req?.params?.id ?? req.token.user.id;
      this.logger.error('balance.get.failed', { userId: id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /balances/summary
   * @summary Get the calculated total balances in SudoSOS
   * @operationId calculateTotalBalances
   * @tags balance - Operations of balance controller
   * @security JWT
   * @param {string} date.query.required - The date for which to calculate the balance.
   * @param {boolean} allowDeleted.query - Whether to include deleted users
   * @return {TotalBalanceResponse} 200 - The requested user's balance
   * @return {BalanceErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  private async calculateTotalBalances(req: RequestWithToken, res: Response): Promise<void> {
    let date: Date | undefined;
    try {
      date = asDate(req.query.date);
    } catch {
      sendError<BalanceErrorResponse>(res, 400, 'INVALID_DATE', 'Invalid date.');
      return;
    }
    if (!date) {
      sendError<BalanceErrorResponse>(res, 400, 'MISSING_DATE', 'Date is required.');
      return;
    }

    try {
      const allowDeleted = asBoolean(req.query.allowDeleted);

      const balances = await new BalanceService().calculateTotalBalances(date, allowDeleted);
      res.json(balances);
    } catch (error) {
      this.logger.error('balance.calculate_total.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
