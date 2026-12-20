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
 * This is the module page of the stripe-controller.
 *
 * @module stripe
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import Dinero from 'dinero.js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import StripeService from '../service/stripe-service';
import { StripeRequest } from './request/stripe-request';
import { StripePaymentIntentResponse } from './response/stripe-response';
import { sendValidationError } from './response/validation-response';
import {
  IdempotencyKeyErrorResponse,
  InternalServerErrorResponse,
  sendError,
  StripeDepositLimitResponse,
  StripeErrorResponse,
} from './response/error-response';

/** Visible ASCII, as Stripe accepts for its own idempotency keys. */
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

export default class StripeController extends BaseController {
  private logger: Logger = log4js.getLogger('StripeController');

  private stripeService: StripeService;

  /**
   * Create a new stripe controller instance
   * @param options
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    this.stripeService = new StripeService();
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/deposits/:depositId': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'own', 'Transfer', ['*'],
          ),
          handler: this.getStripeDepositReceipt.bind(this),
        },
      },
      '/deposit': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', 'all', 'StripeDeposit', ['*'],
          ),
          handler: this.createStripeDeposit.bind(this),
          body: { modelName: 'StripeRequest' },
        },
      },
    };
  }

  /**
   * GET /stripe/deposits/{depositId}
   * @summary Get a deposit receipt for the authenticated recipient
   * @operationId getStripeDepositReceipt
   * @tags stripe - Operations of the stripe controller
   * @param {integer} depositId.path.required - Deposit ID returned by deposit
   * @return {StripeDepositReceiptResponse} 200 - Deposit receipt
   * @return {StripeErrorResponse} 400 - Invalid deposit ID (`INVALID_DEPOSIT_ID`)
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`)
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)
   * @return {StripeErrorResponse} 404 - Deposit not found for this recipient (`DEPOSIT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   * @return {RestrictionErrorResponse} 503 - Maintenance mode (`MAINTENANCE_MODE`)
   * @security JWT
   */
  public async getStripeDepositReceipt(req: RequestWithToken, res: Response): Promise<void> {
    const id = Number(req.params.depositId);
    if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== req.params.depositId) {
      sendError<StripeErrorResponse>(res, 400, 'INVALID_DEPOSIT_ID', 'Invalid deposit ID.');
      return;
    }

    try {
      const deposit = await StripeService.getOwnStripeDeposit(id, req.token.user.id);
      if (!deposit) {
        sendError<StripeErrorResponse>(res, 404, 'DEPOSIT_NOT_FOUND', 'Deposit not found.');
        return;
      }
      res.json(StripeService.asStripeDepositReceiptResponse(deposit));
    } catch (error) {
      this.logger.error('stripe.get_deposit_receipt.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /stripe/deposit
   * @summary Start the stripe deposit flow
   * @operationId deposit
   * @tags stripe - Operations of the stripe controller
   * @param {StripeRequest} request.body.required - The deposit that should be created
   * @param {string} Idempotency-Key.header - Optional key, 1 to 255 visible ASCII characters, unique per top-up. A repeat with the same key and amount returns the same deposit and client secret.
   * @return {StripePaymentIntentResponse} 200 - Payment Intent information
   * @return {ValidationResponse} 400 - Invalid amount, currency, precision or Idempotency-Key
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`)
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)
   * @return {IdempotencyKeyErrorResponse} 409 - The Idempotency-Key was already used with another amount
   * @return {StripeDepositLimitResponse} 422 - Below the minimum without settling debt exactly, or above the balance cap including open deposits
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   * @return {RestrictionErrorResponse} 503 - Maintenance mode (`MAINTENANCE_MODE`)
   * @security JWT
   */
  public async createStripeDeposit(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('stripe.create_deposit');
    const request: StripeRequest = req.body;
    if (!Number.isSafeInteger(request.amount?.amount) || request.amount.currency !== Dinero.defaultCurrency
      || request.amount.precision !== Dinero.defaultPrecision) {
      sendValidationError(res, ['Invalid amount, currency or precision.']);
      return;
    }

    const idempotencyKey = req.get('Idempotency-Key');
    if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      sendValidationError(res, ['Invalid Idempotency-Key header.']);
      return;
    }

    try {
      const amount = Dinero(request.amount);
      const result = await this.stripeService.startStripeDeposit(req.token.user, amount, idempotencyKey);

      if ('error' in result) {
        if (result.error === 'IDEMPOTENCY_KEY_REUSED') {
          sendError<IdempotencyKeyErrorResponse>(
            res, 409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used with another amount.',
          );
          return;
        }
        // Limits follow the ToS. Open deposits count against the maximum.
        if (result.error === 'AMOUNT_TOO_LOW') {
          sendError<StripeDepositLimitResponse>(res, 422, 'AMOUNT_TOO_LOW', 'Top-up amount is too low.');
        } else {
          sendError<StripeDepositLimitResponse>(res, 422, 'AMOUNT_TOO_HIGH', 'Top-up amount is too high.');
        }
        return;
      }

      const { deposit, clientSecret } = result;
      res.status(200).json({
        id: deposit.id,
        createdAt: deposit.createdAt.toISOString(),
        updatedAt: deposit.updatedAt.toISOString(),
        stripeId: deposit.stripePaymentIntent.stripeId,
        clientSecret,
      } satisfies StripePaymentIntentResponse);
    } catch (error) {
      this.logger.error('stripe.create_deposit.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
