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
import StripeWebhookService, { isRetryableWebhookError } from '../service/stripe-webhook-service';
import TerminalPaymentService from '../service/terminal-payment-service';
import WebSocketService from '../service/websocket-service';
import TabService from '../service/tab-service';
import { TabStatus } from '../entity/tab/tab';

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
   * @returns {string} 200 - Public key
   */
  public async getStripePublicKey(req: Request, res: Response): Promise<void> {
    this.logger.trace('stripe.get_public_key', { ip: req.ip });
    const config = Config.get();

    const response: StripePublicKeyResponse = {
      publicKey: config.stripe.publicKey,
      returnUrl: config.stripe.returnUrl,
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
   * @return 400 - Event invalid error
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
      res.status(400).json('Event could not be verified');
      return;
    }

    if (!webhookEvent.type.includes('payment_intent')) {
      this.logger.trace('stripe_webhook.event_ignored', { id: webhookEvent.id, type: webhookEvent.type, reason: 'not_payment_intent' });
      res.status(204).send();
      return;
    }

    if ((webhookEvent.data.object as any)?.metadata?.service !== config.app.name) {
      this.logger.trace('stripe_webhook.event_ignored', {
        id: webhookEvent.id, type: webhookEvent.type, reason: 'other_service', service: config.app.name,
      });
      res.status(204).send();
      return;
    }

    const service = new StripeService();
    const { id } = (webhookEvent.data.object as Stripe.PaymentIntent);
    const paymentIntent = await service.getPaymentIntent(id);
    if (!paymentIntent) {
      this.logger.warn('stripe_webhook.payment_intent_not_found', { eventId: webhookEvent.id, stripeId: id });
      res.status(400).json(`PaymentIntent with ID "${id}" not found.`);
      return;
    }

    // Answer only once the event is handled. When handling fails, the
    // transaction is rolled back. Stripe is only asked to send the event again
    // when that can help: it retries for days and may disable the endpoint.
    try {
      await AppDataSource.manager.transaction(async (manager) => {
        const stripeService = new StripeWebhookService(manager);
        await stripeService.handleWebhookEvent(webhookEvent);
      });
    } catch (error) {
      this.logger.error('stripe_webhook.handle.failed', { eventId: webhookEvent.id, type: webhookEvent.type }, error);
      if (isRetryableWebhookError(error)) res.status(500).json('Internal server error.');
      else res.status(204).send();
      return;
    }

    res.status(204).send();

    // Deliberately after the transaction has committed. A terminal payment
    // reaching `paid` makes the point of sale clear its cart, so telling it
    // about a state that later rolls back would lose a sale. Not awaited, so
    // Stripe does not wait for the receipt email; both calls swallow errors.
    void (async () => {
      await this.emitTerminalPaymentUpdate(paymentIntent.id);
      await this.finishTabUpdate(paymentIntent.id, webhookEvent.type);
    })();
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

  /**
   * Report the new state of the tab behind a payment intent, if the intent was
   * an attempt to pay one. When this intent has just paid the tab, also email
   * its receipt. Other events for the tab (a late cancellation of an earlier
   * attempt, say) only report its state, so the receipt is sent once.
   *
   * Only call this once the webhook's database transaction has committed:
   * the receipt must never be sent for a payment that is rolled back. Failures
   * are logged and swallowed; a receipt can be resent from the dashboard.
   * @param paymentIntentId - Database ID of the Stripe payment intent.
   * @param eventType - Type of the Stripe event that was handled.
   */
  private async finishTabUpdate(paymentIntentId: number, eventType: Stripe.Event['type']): Promise<void> {
    try {
      const service = new TabService();
      const tab = await service.getTabByPaymentIntentId(paymentIntentId);
      if (!tab) return;

      await service.emitUpdate(tab);

      if (eventType === 'payment_intent.succeeded' && tab.status === TabStatus.PAID
        && await service.wasPaidWith(tab, paymentIntentId)) {
        await service.sendReceiptOnce(tab);
      }
    } catch (error) {
      this.logger.error('stripe_webhook.finish_tab_update.failed', { paymentIntentId }, error);
    }
  }
}
