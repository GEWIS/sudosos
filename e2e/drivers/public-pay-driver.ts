import { appendFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { getVerifyEnv } from '../fixtures/scenario';
import { WalletSessionDriver } from './session-drivers';

type IntentStatus = 'requires_payment_method' | 'processing' | 'succeeded' | 'canceled';
type ConfirmResult = 'succeeded' | 'processing' | 'declined' | 'canceled';

const STRIPE_JS = `
window.Stripe = (key) => {
  if (key !== 'pk_test_sudosos_verify') throw Error('Unexpected Stripe configuration');
  const idOf = (secret) => {
    const match = /^(pi_verify_\\d+)_secret_verify$/.exec(secret);
    if (!match) throw Error('Unexpected client secret');
    return match[1];
  };
  return {
    elements: ({ clientSecret }) => ({
      clientSecret,
      create: () => ({
        mount: (node) => { node.textContent = 'Card details'; },
        destroy() {},
      }),
    }),
    retrievePaymentIntent: async (secret) => ({
      paymentIntent: { id: idOf(secret), status: await window.stripeStatus(idOf(secret)) },
    }),
    confirmPayment: async ({ elements, confirmParams }) => {
      const secret = elements.clientSecret;
      const remembered = Object.values(sessionStorage).includes(secret);
      const result = await window.stripeConfirm(idOf(secret), confirmParams.return_url, remembered);
      if (result === 'declined') {
        return { error: {
          type: 'card_error',
          message: 'Your card was declined.',
          payment_intent: { status: 'requires_payment_method' },
        } };
      }
      if (result === 'canceled') {
        return { error: { type: 'invalid_request_error', payment_intent: { status: 'canceled' } } };
      }
      const url = new URL(confirmParams.return_url);
      url.searchParams.set('payment_intent', idOf(secret));
      url.searchParams.set('payment_intent_client_secret', secret);
      url.searchParams.set('redirect_status', result === 'processing' ? 'pending' : 'succeeded');
      location.replace(url);
      return new Promise(() => {});
    },
  };
};`;

export class PublicPayDriver extends WalletSessionDriver {
  public readonly requests: string[];
  public readonly confirmed: string[] = [];
  private readonly statuses = new Map<string, IntentStatus>();
  private nextResult: ConfirmResult = 'succeeded';

  public constructor(public readonly tab: Page) {
    super(tab);
    this.requests = this.recordApiRequests().requests;
  }

  public async stubStripe(): Promise<void> {
    await this.tab.exposeFunction('stripeStatus', (id: string) => this.statuses.get(id) ?? 'requires_payment_method');
    await this.tab.exposeFunction('stripeConfirm', (id: string, returnUrl: string, remembered: boolean) => {
      expect(remembered, 'the client secret is stored before the first confirm').toBe(true);
      const { origin, pathname, search } = new URL(returnUrl);
      expect(origin).toBe(new URL(getVerifyEnv().walletUrl).origin);
      expect(pathname).toMatch(/^\/pay\/[0-9a-f-]{36}$/);
      expect(search).toBe('');
      this.confirmed.push(id);
      if (this.nextResult !== 'declined') this.statuses.set(id, this.nextResult);
      return this.nextResult;
    });
    await this.tab.route('https://js.stripe.com/**', (route) =>
      route.fulfill({ contentType: 'application/javascript', body: STRIPE_JS }),
    );
  }

  public async openLink(uuid: string): Promise<void> {
    await this.open(`/pay/${encodeURIComponent(uuid)}`);
  }

  public payButton() {
    return this.button(/^Pay €/);
  }

  public form() {
    return this.tab.getByRole('dialog', { name: 'Pay securely with Stripe' });
  }

  public async openForm(): Promise<void> {
    await this.payButton().click();
    await expect(this.form()).toBeVisible();
  }

  public async confirm(result: ConfirmResult): Promise<void> {
    this.nextResult = result;
    await this.form().getByRole('button', { name: 'Confirm payment' }).click();
  }

  public treasurer() {
    return this.link('treasurer+wallet@example.test');
  }

  public starts(): string[] {
    return this.requests.filter((request) => request.startsWith('POST '));
  }
}

export async function arrangeIntentStatus(stripeId: string, status: 'processing' | 'requires_action'): Promise<void> {
  await appendFile(getVerifyEnv().stripeProcessingFile, `${stripeId} ${status}\n`);
}
