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
 * This is the module page of the stripe-webhook-controller.
 *
 * @module stripe
 */

import log4js, { Logger } from 'log4js';
import { Request, Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import StripeService from '../service/stripe-service';
import { RequestWithRawBody } from '../helpers/raw-body';
import { StripePublicKeyResponse } from './response/stripe-response';
import { AppDataSource } from '../database/database';
import Stripe from 'stripe';
import Config from '../config';
import StripeWebhookService from '../service/stripe-webhook-service';
import TerminalPaymentService from '../service/terminal-payment-service';
import WebSocketService from '../service/websocket-service';
import { withSqliteTransactionLock } from '../helpers/database';
import {
  InternalServerErrorResponse,
  sendError,
  StripeWebhookErrorResponse,
} from './response/error-response';

export default class StripeWebhookController extends BaseController {
  private logger: Logger = log4js.getLogger('StripeWebhookController');

  /**
   * Create a new stripe webhook controller instance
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
      '/public': {
        GET: {
          policy: async () => true,
          restrictions: { availableDuringMaintenance: true },
          handler: this.getStripePublicKey.bind(this),
        },
      },
      '/webhook': {
        POST: {
          policy: async () => true,
          handler: this.handleWebhookEvent.bind(this),
        },
      },
    };
  }

  /**
   * GET /stripe/public
   * @operationId getStripePublicKey
   * @summary Get the Stripe public key
   * @tags stripe - Operations of the stripe controller
   * @return {StripePublicKeyResponse} 200 - Public key and return URL
   */
  public async getStripePublicKey(req: Request, res: Response): Promise<void> {
    this.logger.trace('stripe.get_public_key', { ip: req.ip });
    const config = Config.get();

    const response: StripePublicKeyResponse = {
      publicKey: config.stripe.publicKey,
      returnUrl: config.stripe.returnUrl,
      minTopupAmount: config.stripe.minTopupAmount,
      maxBalanceAmount: config.stripe.maxBalanceAmount,
    };

    res.json(response);
  }

  /**
   * POST /stripe/webhook
   *
   * @summary Webhook for Stripe event updates
   * @operationId webhook
   * @tags stripe - Operations of the stripe controller
   * @return 204 - Success
   * @return {StripeWebhookErrorResponse} 400 - Event invalid error (`INVALID_WEBHOOK_SIGNATURE`, `PAYMENT_INTENT_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Settling the payment failed, retry delivery (`INTERNAL_SERVER_ERROR`)
   */
  public async handleWebhookEvent(req: RequestWithRawBody, res: Response): Promise<void> {
    this.logger.trace('stripe_webhook.receive', { id: req.body?.id, type: req.body?.type });
    const config = Config.get();
    const { rawBody } = req;
    const signature = req.headers['stripe-signature'];

    let webhookEvent: Stripe.Event;
    try {
      webhookEvent = await new StripeWebhookService().constructWebhookEvent(rawBody, signature);
    } catch (error) {
      sendError<StripeWebhookErrorResponse>(res, 400, 'INVALID_WEBHOOK_SIGNATURE', 'Event could not be verified.');
      return;
    }

    const id = StripeWebhookService.getPaymentIntentStripeId(webhookEvent);
    if (!id) {
      this.logger.trace('stripe_webhook.event_ignored', { id: webhookEvent.id, type: webhookEvent.type, reason: 'not_payment_intent' });
      res.status(204).send();
      return;
    }

    // A reader carries no metadata of this service. Whether its event is for
    // this service follows from whether the intent it processed is known.
    const isReaderEvent = webhookEvent.type.startsWith('terminal.reader.');
    if (!isReaderEvent && (webhookEvent.data.object as any)?.metadata?.service !== config.app.name) {
      this.logger.trace('stripe_webhook.event_ignored', {
        id: webhookEvent.id, type: webhookEvent.type, reason: 'other_service', service: config.app.name,
      });
      res.status(204).send();
      return;
    }

    try {
      // On SQLite, an overlapping delivery would otherwise commit inside this one's transaction.
      const paymentIntent = await withSqliteTransactionLock(() => AppDataSource.manager.transaction(async (manager) => {
        const stripeService = new StripeService(manager);
        // Overlapping deliveries for one intent must not both settle it.
        await stripeService.lockPaymentIntent({ stripeId: id });
        const intent = await stripeService.getPaymentIntent(id);
        if (!intent) return null;

        await new StripeWebhookService(manager).handleWebhookEvent(webhookEvent, intent);
        return intent;
      }));
      if (!paymentIntent) {
        if (isReaderEvent) {
          this.logger.trace('stripe_webhook.event_ignored', {
            id: webhookEvent.id, type: webhookEvent.type, reason: 'unknown_payment_intent', stripeId: id,
          });
          res.status(204).send();
          return;
        }
        this.logger.warn('stripe_webhook.payment_intent_not_found', { eventId: webhookEvent.id, stripeId: id });
        sendError<StripeWebhookErrorResponse>(
          res, 400, 'PAYMENT_INTENT_NOT_FOUND', `PaymentIntent with ID "${id}" not found.`,
        );
        return;
      }

      // Acknowledge only after commit: a failed settlement answers 500, so Stripe delivers it again.
      res.status(204).send();
      await this.emitTerminalPaymentUpdate(paymentIntent.id);
    } catch (error) {
      this.logger.error('stripe_webhook.handle.failed', { eventId: webhookEvent.id, type: webhookEvent.type }, error);
      if (!res.headersSent) {
        sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      }
    }
  }

  /**
   * Report the new state of the terminal payment behind a payment intent, if
   * the intent belongs to one.
   *
   * Only call this once the webhook's database transaction has committed, so
   * subscribers never see state that is rolled back afterwards. Failures are
   * logged and swallowed: the payment has already been processed by this point
   * and a websocket problem must not turn that into an error.
   * @param paymentIntentId - Database ID of the Stripe payment intent.
   */
  private async emitTerminalPaymentUpdate(paymentIntentId: number): Promise<void> {
    try {
      const service = new TerminalPaymentService();
      const terminalPayment = await service.getTerminalPaymentByPaymentIntentId(paymentIntentId);
      if (!terminalPayment) return;

      const response = await TerminalPaymentService.asTerminalPaymentResponse(terminalPayment);
      await WebSocketService.emitTerminalPaymentUpdated(response);
    } catch (error) {
      this.logger.error('stripe_webhook.emit_terminal_payment_update.failed', { paymentIntentId }, error);
    }
  }
}
