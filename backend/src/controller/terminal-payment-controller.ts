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
 * This is the module page of the terminal payment controller
 *
 * @module stripe/terminal-payment
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { CreateTerminalPaymentRequest, StartTerminalPaymentRequest } from './request/terminal-payment-request';
import TerminalPaymentService from '../service/terminal-payment-service';
import StripeService from '../service/stripe-service';
import { asNumber } from '../helpers/validators';
import { TerminalPaymentState } from '../entity/transactions/terminal/terminal-payment';
import WebSocketService from '../service/websocket-service';
import { runInBackground } from '../helpers/background-tasks';
import {
  InternalServerErrorResponse,
  sendError,
  TerminalPaymentErrorResponse,
} from './response/error-response';
import { StripePaymentTerminalResponse } from './response/stripe-response';
import { TerminalPaymentResponse } from './response/terminal-payment-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

export default class TerminalPaymentController extends BaseController {
  private logger: Logger = log4js.getLogger('TerminalPaymentController');

  /**
   * Create a new stripe controller instance
   * @param options
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', 'own', 'TerminalPayment', ['*'],
          ),
          handler: this.createTerminalPayment.bind(this),
          body: { schema: CreateTerminalPaymentRequest },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', await TerminalPaymentController.getRelation(req), 'TerminalPayment', ['*'],
          ),
          handler: this.getSingleTerminalPayment.bind(this),
        },
      },
      '/:id(\\d+)/cancel': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'cancel', await TerminalPaymentController.getRelation(req), 'TerminalPayment', ['*'],
          ),
          handler: this.cancelTerminalPayment.bind(this),
        },
      },
      '/:id(\\d+)/start': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create', await TerminalPaymentController.getRelation(req), 'TerminalPayment', ['*'],
          ),
          handler: this.startTerminalPayment.bind(this),
          body: { schema: StartTerminalPaymentRequest },
        },
      },
      '/terminals': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'own', 'TerminalPayment', ['*'],
          ),
          handler: this.getStripeTerminals.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'post',
    path: '/terminal-payments',
    operationId: 'createTerminalPayment',
    summary: 'Create a terminal payment before executing.',
    tag: 'terminalPayments',
    body: { schema: CreateTerminalPaymentRequest, description: 'The terminal payment that should be created.' },
    responses: {
      201: [TerminalPaymentResponse, 'Terminal Payment'],
      400: [TerminalPaymentErrorResponse, 'Validation failure (`INVALID_TERMINAL_PAYMENT`, `UNSUPPORTED_USER_TYPE`)'],
      403: [TerminalPaymentErrorResponse, 'POS authorization error (`POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async createTerminalPayment(req: RequestWithToken, res: Response<TerminalPaymentResponse>): Promise<void> {
    this.logger.trace('terminal_payment.create');
    const request = req.body as CreateTerminalPaymentRequest;

    try {
      const { valid, context, reason } = await new TerminalPaymentService().verifyTerminalPaymentRequest(
        request, req.token.user, req.token.posId,
      );

      if (!valid) {
        switch (reason) {
          case 'UNSUPPORTED_USER_TYPE': {
            const fromUser = context?.users.get(request.transaction.from);
            sendError<TerminalPaymentErrorResponse>(
              res, 400, 'UNSUPPORTED_USER_TYPE',
              `Could not create terminalPayment for user "${fromUser?.toString()}", because their account type is "${fromUser?.type}"`,
            );
            return;
          }
          case 'INVALID_GUEST_PAYER':
            sendError<TerminalPaymentErrorResponse>(
              res, 400, 'INVALID_TERMINAL_PAYMENT',
              'Terminal payments must be booked on the point of sale\'s own POINT_OF_SALE account.',
            );
            return;
          case 'POS_REQUIRES_AUTHENTICATION':
            sendError<TerminalPaymentErrorResponse>(
              res, 403, 'POS_REQUIRES_AUTHENTICATION',
              'This point of sale requires authentication at the point of sale.',
            );
            return;
          case 'NOT_POS_CASHIER':
            sendError<TerminalPaymentErrorResponse>(
              res, 403, 'NOT_POS_CASHIER',
              'Not authorized to create transactions for other users on this point of sale.',
            );
            return;
          default:
            sendError<TerminalPaymentErrorResponse>(
              res, 400, 'INVALID_TERMINAL_PAYMENT', 'Could not validate terminalPayment.',
            );
            return;
        }
      }

      // Not wrapped in a transaction: the service calls Stripe first and then saves in one of its own.
      const terminalPayment = await new TerminalPaymentService().createTerminalPayment(request, context);
      const result = TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);

      res.status(201).json(result);
    } catch (error) {
      this.logger.error('terminal_payment.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/terminal-payments/{id}',
    operationId: 'getSingleTerminalPayment',
    summary: 'Get single terminal payment by ID',
    tag: 'terminalPayments',
    params: {
      id: z.int().meta({ description: 'The ID of the terminal payment' }),
    },
    responses: {
      200: [TerminalPaymentResponse, 'Terminal Payment'],
      404: [TerminalPaymentErrorResponse, 'Not found (`TERMINAL_PAYMENT_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getSingleTerminalPayment(req: RequestWithToken, res: Response<TerminalPaymentResponse>): Promise<void> {
    this.logger.trace('terminal_payment.get', { id: req.params.id });
    const rawId = req.params.id;

    try {
      const id = Number.parseInt(rawId, 10);

      const service = new TerminalPaymentService();
      const terminalPayment = await service.getTerminalPayment(id);

      if (terminalPayment == null) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_PAYMENT_NOT_FOUND', `Terminal Payment with ID "${id}" not found.`,
        );
        return;
      }

      const result = TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);
      res.status(200).json(result);
    } catch (error) {
      this.logger.error('terminal_payment.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/terminal-payments/{id}/start',
    operationId: 'startTerminalPayment',
    summary: 'Start the payment process on the terminal for the TerminalPayment with the given ID',
    tag: 'terminalPayments',
    params: {
      id: z.int().meta({ description: 'The ID of the terminal payment' }),
    },
    body: { schema: StartTerminalPaymentRequest, description: 'Payment options' },
    responses: {
      204: 'Success',
      400: [ValidationResponse, 'Validation failure'],
      404: [TerminalPaymentErrorResponse, 'Terminal Payment or terminal not found (`TERMINAL_PAYMENT_NOT_FOUND`, `TERMINAL_NOT_FOUND`)'],
      409: [TerminalPaymentErrorResponse, 'Terminal unavailable or invalid payment state (`TERMINAL_UNAVAILABLE`, `TERMINAL_PAYMENT_ALREADY_PAID`, `TERMINAL_PAYMENT_CANCELLED`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async startTerminalPayment(req: RequestWithToken, res: Response<never>): Promise<void> {
    this.logger.trace('terminal_payment.start', { id: req.params.id });
    const rawId = req.params.id;
    const request = req.body as StartTerminalPaymentRequest;

    try {
      const id = Number.parseInt(rawId, 10);

      const service = new TerminalPaymentService();
      const terminalPayment = await service.getTerminalPayment(id);

      if (!terminalPayment) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_PAYMENT_NOT_FOUND', `Terminal Payment with ID "${id}" not found.`,
        );
        return;
      }

      if (terminalPayment.getState() === TerminalPaymentState.PAID) {
        sendError<TerminalPaymentErrorResponse>(
          res, 409, 'TERMINAL_PAYMENT_ALREADY_PAID', 'TerminalPayment already paid.',
        );
        return;
      }

      if (terminalPayment.getState() === TerminalPaymentState.CANCELLED) {
        sendError<TerminalPaymentErrorResponse>(
          res, 409, 'TERMINAL_PAYMENT_CANCELLED', 'TerminalPayment is cancelled.',
        );
        return;
      }

      // Restarting a processing terminal payment is OK, as it can be used to
      // force-restart a terminal payment, for example when you reboot the
      // terminal reader and payment is not yet done. SudoSOS does not get
      // events like these. A declined payment is restarted the same way.

      const terminal = await new StripeService().getSingleTerminal(request.stripeTerminalId);
      if (!terminal) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_NOT_FOUND', `Stripe terminal with ID "${request.stripeTerminalId}" not found.`,
        );
        return;
      }

      if (!terminal.available) {
        sendError<TerminalPaymentErrorResponse>(
          res, 409, 'TERMINAL_UNAVAILABLE', 'Terminal unavailable (is it in use?)',
        );
        return;
      }

      // Not wrapped in a transaction: the service calls Stripe, which must not hold a database lock.
      await service.startTerminalPayment(id, request);
      runInBackground(this.emitStateChange(id));
      res.status(204).send();
    } catch (error) {
      this.logger.error('terminal_payment.start.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/terminal-payments/{id}/cancel',
    operationId: 'cancelTerminalPayment',
    summary: 'Cancel a Terminal Payment that is created/processing/declined',
    tag: 'terminalPayments',
    params: {
      id: z.int().meta({ description: 'The ID of the terminal payment' }),
    },
    responses: {
      200: [TerminalPaymentResponse, 'Terminal Payment'],
      404: [TerminalPaymentErrorResponse, 'TerminalPayment not found (`TERMINAL_PAYMENT_NOT_FOUND`)'],
      409: [TerminalPaymentErrorResponse, 'TerminalPayment not created/processing/declined (`TERMINAL_PAYMENT_NOT_CANCELLABLE`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async cancelTerminalPayment(req: RequestWithToken, res: Response<TerminalPaymentResponse>): Promise<void> {
    this.logger.trace('terminal_payment.cancel', { id: req.params.id });
    const rawId = req.params.id;

    try {
      const id = Number.parseInt(rawId, 10);

      const service = new TerminalPaymentService();
      let terminalPayment = await service.getTerminalPayment(id);

      if (!terminalPayment) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_PAYMENT_NOT_FOUND', `Terminal Payment with ID "${id}" not found.`,
        );
        return;
      }

      if (!terminalPayment.isOpen()) {
        sendError<TerminalPaymentErrorResponse>(
          res, 409, 'TERMINAL_PAYMENT_NOT_CANCELLABLE',
          `Terminal Payment cannot be cancelled, because it has state "${terminalPayment.getState()}"`,
        );
        return;
      }

      // Not wrapped in a transaction: the service calls Stripe first and then saves in one of its own.
      terminalPayment = await service.cancelTerminalPayment(id);

      const response = TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);
      runInBackground(this.emitStateChange(id));
      res.status(200).json(response);
    } catch (error) {
      this.logger.error('terminal_payment.cancel.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/terminal-payments/terminals',
    operationId: 'getStripeTerminals',
    summary: 'Get all Stripe terminals',
    tag: 'terminalPayments',
    responses: {
      200: [z.array(StripePaymentTerminalResponse), 'Stripe Terminals'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getStripeTerminals(req: RequestWithToken, res: Response<StripePaymentTerminalResponse[]>): Promise<void> {
    this.logger.trace('terminal_payment.list_terminals');

    try {
      const service = new StripeService();
      const terminals = await service.getTerminals();
      const response = terminals.map((t) => StripeService.asStripePaymentTerminalResponse(t));

      res.status(200).json(response);
    } catch (error) {
      this.logger.error('terminal_payment.list_terminals.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Function to determine which credentials are needed to get terminalPayments:
   *   - all if user is not connected
   *   - own if user is connected
   * @param req - Request with terminalPayment ID as param
   * @return whether terminalPayment is connected to user token
   */
  private static async getRelation(req: RequestWithToken): Promise<'all' | 'own'> {
    const id = asNumber(req.params.id);
    const userId = req.token.user.id;

    // Shared with the websocket room policy, which authorizes subscriptions to
    // a single terminal payment's updates.
    return new TerminalPaymentService().getRelation(id, userId);
  }

  /**
   * Report a terminal payment's current state to websocket subscribers.
   *
   * Always called after the database transaction that changed the state has
   * committed, so a subscriber is never told about work that later rolls back.
   *
   * Run it with `runInBackground` rather than awaiting it. Failures are logged
   * and swallowed here, so a websocket problem affects neither the HTTP
   * response nor the payment, and a slow emit does not add latency to the
   * response. This mirrors how TransactionService emits `transaction:created`.
   * @param id ID of the TerminalPayment whose state changed.
   */
  private async emitStateChange(id: number): Promise<void> {
    try {
      const terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      if (!terminalPayment) return;
      const response = TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);
      await WebSocketService.emitTerminalPaymentUpdated(response);
    } catch (error) {
      this.logger.error('terminal_payment.emit_update.failed', { id }, error);
    }
  }

}
