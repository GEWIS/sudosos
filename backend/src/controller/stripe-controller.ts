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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import StripeService from '../service/stripe-service';
import { StripeRequest } from './request/stripe-request';
import { StripePaymentIntentResponse, StripeDepositReceiptResponse } from './response/stripe-response';
import { sendValidationError, ValidationResponse } from './response/validation-response';
import {
  IdempotencyKeyErrorResponse,
  InternalServerErrorResponse,
  sendError,
  StripeDepositLimitResponse,
  StripeErrorResponse,
  PolicyErrorResponse,
  RestrictionErrorResponse,
  TokenErrorResponse,
} from './response/error-response';
import { Operation } from '../openapi/operation';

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
      '/deposits': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', 'all', 'StripeDeposit', ['*'],
          ),
          handler: this.createStripeDeposit.bind(this),
          body: { schema: StripeRequest },
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/stripe/deposits/{depositId}',
    operationId: 'getStripeDepositReceipt',
    summary: 'Get a deposit receipt for the authenticated recipient',
    tag: 'stripe',
    params: {
      depositId: z.int().meta({ description: 'Deposit ID returned by deposit' }),
    },
    responses: {
      200: [StripeDepositReceiptResponse, 'Deposit receipt'],
      400: [StripeErrorResponse, 'Invalid deposit ID (`INVALID_DEPOSIT_ID`)'],
      401: [TokenErrorResponse, 'Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)'],
      403: [PolicyErrorResponse, 'Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)'],
      404: [StripeErrorResponse, 'Deposit not found for this recipient (`DEPOSIT_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
      503: [RestrictionErrorResponse, 'Maintenance mode (`MAINTENANCE_MODE`)'],
    },
  })
  public async getStripeDepositReceipt(req: RequestWithToken, res: Response<StripeDepositReceiptResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/stripe/deposits',
    operationId: 'deposit',
    summary: 'Start the stripe deposit flow',
    tag: 'stripe',
    headers: {
      'Idempotency-Key': z.string().optional().meta({ description: 'Optional key, 1 to 255 visible ASCII characters, unique per top-up. A repeat with the same key and amount returns the same deposit and client secret.' }),
    },
    body: { schema: StripeRequest, description: 'The deposit that should be created' },
    responses: {
      201: [StripePaymentIntentResponse, 'Payment Intent information'],
      400: [z.xor([ValidationResponse, StripeDepositLimitResponse]), 'Invalid amount/currency/precision/Idempotency-Key, or below the minimum / above the balance cap (`AMOUNT_TOO_LOW`, `AMOUNT_TOO_HIGH`)'],
      401: [TokenErrorResponse, 'Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)'],
      403: [PolicyErrorResponse, 'Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)'],
      409: [IdempotencyKeyErrorResponse, 'The Idempotency-Key was already used with another amount'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
      503: [RestrictionErrorResponse, 'Maintenance mode (`MAINTENANCE_MODE`)'],
    },
  })
  public async createStripeDeposit(req: RequestWithToken, res: Response<StripePaymentIntentResponse>): Promise<void> {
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
          sendError<StripeDepositLimitResponse>(res, 400, 'AMOUNT_TOO_LOW', 'Top-up amount is too low.');
        } else {
          sendError<StripeDepositLimitResponse>(res, 400, 'AMOUNT_TOO_HIGH', 'Top-up amount is too high.');
        }
        return;
      }

      const { deposit, clientSecret } = result;
      res.status(201).json({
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
