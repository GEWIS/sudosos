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
 * @module stripe/terminal-payment
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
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
import {
  InvalidStateTransitionError, NotFoundError, TerminalNotFoundError, TerminalUnavailableError,
} from '../errors';

export default class TerminalPaymentController extends BaseController {
  private logger: Logger = log4js.getLogger('TerminalPaymentController');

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
          body: { modelName: 'CreateTerminalPaymentRequest' },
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
          body: { modelName: 'StartTerminalPaymentRequest' },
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

  /**
   * POST /terminal-payments
   *
   * @summary Create a terminal payment before executing.
   * @operationId createTerminalPayment
   * @tags terminalPayments - Operations of the terminal payment controller
   * @security JWT
   * @param {CreateTerminalPaymentRequest} request.body.required - The terminal
   * payment that should be created.
   * @return {TerminalPaymentResponse} 201 - Terminal Payment
   * @return {TerminalPaymentErrorResponse} 400 - Validation failure (`INVALID_TERMINAL_PAYMENT`, `UNSUPPORTED_USER_TYPE`)
   * @return {TerminalPaymentErrorResponse} 403 - POS authorization error (`POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async createTerminalPayment(req: RequestWithToken, res: Response): Promise<void> {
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
      const terminalPayment = await new TerminalPaymentService().createTerminalPayment(request, context, req.token.user);
      const result = TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);

      res.status(201).json(result);
    } catch (error) {
      this.logger.error('terminal_payment.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /terminal-payments/{id}
   * @summary Get single terminal payment by ID
   * @operationId getSingleTerminalPayment
   * @tags terminalPayments - Operations of the terminal payment controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the terminal payment
   * @return {TerminalPaymentResponse} 200 - Terminal Payment
   * @return {TerminalPaymentErrorResponse} 404 - Not found (`TERMINAL_PAYMENT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getSingleTerminalPayment(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * POST /terminal-payments/{id}/start
   * @summary Start the payment process on the terminal for the TerminalPayment
   * with the given ID
   * @operationId startTerminalPayment
   * @tags terminalPayments - Operations of the terminal payment controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the terminal payment
   * @param {StartTerminalPaymentRequest} request.body.required - Payment options
   * @return 204 - Success
   * @return {ValidationResponse} 400 - Validation failure
   * @return {TerminalPaymentErrorResponse} 404 - Terminal Payment or terminal not found (`TERMINAL_PAYMENT_NOT_FOUND`, `TERMINAL_NOT_FOUND`)
   * @return {TerminalPaymentErrorResponse} 409 - Terminal reader claimed or in use, or invalid payment state (`TERMINAL_UNAVAILABLE`, `TERMINAL_PAYMENT_ALREADY_PAID`, `TERMINAL_PAYMENT_CANCELLED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async startTerminalPayment(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('terminal_payment.start', { id: req.params.id });
    const rawId = req.params.id;
    const request = req.body as StartTerminalPaymentRequest;
    const id = Number.parseInt(rawId, 10);

    try {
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

      // Not wrapped in a transaction: the service claims the reader and calls
      // Stripe before saving, so no database lock is held during the call.
      await service.startTerminalPayment(id, request, req.token.user);
      runInBackground(this.emitStateChange(id));
      res.status(204).send();
    } catch (error) {
      if (error instanceof TerminalUnavailableError) {
        sendError<TerminalPaymentErrorResponse>(
          res, 409, 'TERMINAL_UNAVAILABLE', 'Terminal unavailable (is it in use?)',
        );
        return;
      }

      if (error instanceof TerminalNotFoundError) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_NOT_FOUND', error.message,
        );
        return;
      }

      if (error instanceof NotFoundError) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_PAYMENT_NOT_FOUND', `Terminal Payment with ID "${id}" not found.`,
        );
        return;
      }

      this.logger.error('terminal_payment.start.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /terminal-payments/{id}/cancel
   * @summary Cancel a Terminal Payment that is created/processing/declined
   * @operationId cancelTerminalPayment
   * @tags terminalPayments - Operations of the terminal payment controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the terminal payment
   * @return {TerminalPaymentResponse} 200 - Terminal Payment
   * @return {TerminalPaymentErrorResponse} 404 - TerminalPayment not found (`TERMINAL_PAYMENT_NOT_FOUND`)
   * @return {TerminalPaymentErrorResponse} 409 - TerminalPayment cannot be cancelled because its state is not created/processing/declined, or because it was or is being charged; load the TerminalPayment to see its state (`TERMINAL_PAYMENT_NOT_CANCELLABLE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async cancelTerminalPayment(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('terminal_payment.cancel', { id: req.params.id });
    const rawId = req.params.id;
    const id = Number.parseInt(rawId, 10);

    try {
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
      terminalPayment = await service.cancelTerminalPayment(id, req.token.user);

      const response = TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);
      runInBackground(this.emitStateChange(id));
      res.status(200).json(response);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<TerminalPaymentErrorResponse>(
          res, 404, 'TERMINAL_PAYMENT_NOT_FOUND', `Terminal Payment with ID "${id}" not found.`,
        );
        return;
      }
      if (error instanceof InvalidStateTransitionError) {
        sendError<TerminalPaymentErrorResponse>(
          res, 409, 'TERMINAL_PAYMENT_NOT_CANCELLABLE', error.message,
        );
        return;
      }
      this.logger.error('terminal_payment.cancel.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /terminal-payments/terminals
   * @summary Get all Stripe terminals
   * @operationId getStripeTerminals
   * @tags terminalPayments - Operations of the terminal payment controller
   * @security JWT
   * @return {Array<StripePaymentTerminalResponse>} 200 - Stripe Terminals
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getStripeTerminals(req: RequestWithToken, res: Response): Promise<void> {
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
   * Determines which credentials are needed to get a terminal payment:
   *   - `own` if the user created it, it is booked on them, or they are the buyer or creator of its final transaction
   *   - `all` otherwise, and when the terminal payment does not exist
   * @param req - Request with terminalPayment ID as param
   * @returns whether terminalPayment is connected to user token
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
   * @param id - ID of the TerminalPayment whose state changed.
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
