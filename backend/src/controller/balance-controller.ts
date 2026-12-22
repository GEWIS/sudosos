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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import BalanceService, { asBalanceOrderColumn, GetBalanceParameters } from '../service/balance-service';
import UserService from '../service/user-service';
import UserController from './user-controller';
import { asArrayOfUserTypes, asBoolean, asDate, asDinero } from '../helpers/validators';
import { asOrderingDirection } from '../helpers/ordering';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import {
  BalanceErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';
import { PaginatedBalanceResponse, TotalBalanceResponse } from './response/balance-response';
import BalanceResponse from './response/balance-response';
import { UserTypeSchema } from './response/user-response';
import { Operation } from '../openapi/operation';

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

  @Operation({
    method: 'get',
    path: '/balances',
    operationId: 'getBalances',
    summary: 'Get balance of the current user',
    tag: 'balance',
    responses: {
      200: [BalanceResponse, 'The requested user\'s balance'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async getOwnBalance(req: RequestWithToken, res: Response<BalanceResponse>): Promise<void> {
    try {
      res.json(await new BalanceService().getBalance(req.token.user.id));
    } catch (error) {
      this.logger.error('balance.get_own.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/balances/all',
    operationId: 'getAllBalance',
    summary: 'Get balance of all users',
    tag: 'balance',
    query: {
      date: z.string().optional().meta({ description: 'Timestamp to get balances for' }),
      minBalance: z.int().optional().meta({ description: 'Minimum balance' }),
      maxBalance: z.int().optional().meta({ description: 'Maximum balance' }),
      hasFine: z.boolean().optional().meta({ description: 'Only users with(out) fines' }),
      minFine: z.int().optional().meta({ description: 'Minimum fine' }),
      maxFine: z.int().optional().meta({ description: 'Maximum fine' }),
      userTypes: z.array(UserTypeSchema).optional().meta({ description: 'Filter based on user type.' }),
      orderBy: z.string().optional().meta({ description: 'Column to order balance by - eg: id,amount' }),
      orderDirection: z.enum(['ASC', 'DESC']).optional().meta({ description: 'Order direction' }),
      includeDeleted: z.boolean().optional().meta({ description: 'Whether to include deleted users' }),
      inactive: z.boolean().optional().meta({ description: 'Whether to only return inactive users' }),
      take: z.int().optional().meta({ description: 'How many transactions the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transactions should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedBalanceResponse, 'The requested user\'s balance'],
      400: [BalanceErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async getAllBalances(req: RequestWithToken, res: Response<PaginatedBalanceResponse>): Promise<void> {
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
        includeDeleted: asBoolean(req.query.includeDeleted),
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

  @Operation({
    method: 'get',
    path: '/balances/{id}',
    operationId: 'getBalanceId',
    summary: 'Retrieves the requested balance',
    tag: 'balance',
    params: {
      id: z.int().meta({ description: 'The id of the user for which the saldo is requested' }),
    },
    responses: {
      200: [BalanceResponse, 'The requested user\'s balance'],
      404: [BalanceErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async getBalance(req: RequestWithToken, res: Response<BalanceResponse>): Promise<void> {
    try {
      const userId = Number.parseInt(req.params.id, 10);
      // Include deleted users so admins can audit closed accounts
      const user = await new UserService().getSingleUser(userId, { allowDeleted: true });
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

  @Operation({
    method: 'get',
    path: '/balances/summary',
    operationId: 'calculateTotalBalances',
    summary: 'Get the calculated total balances in SudoSOS',
    tag: 'balance',
    query: {
      date: z.string().meta({ description: 'The date for which to calculate the balance.' }),
      includeDeleted: z.boolean().optional().meta({ description: 'Whether to include deleted users' }),
    },
    responses: {
      200: [TotalBalanceResponse, 'The requested user\'s balance'],
      400: [BalanceErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  private async calculateTotalBalances(req: RequestWithToken, res: Response<TotalBalanceResponse>): Promise<void> {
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
      const includeDeleted = asBoolean(req.query.includeDeleted);

      const balances = await new BalanceService().calculateTotalBalances(date, includeDeleted);
      res.json(balances);
    } catch (error) {
      this.logger.error('balance.calculate_total.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
