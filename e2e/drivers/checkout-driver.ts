import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import {
  getVerifyEnv,
  loginMockViaApi,
  requestWithToken,
  scenario,
  type ArrangedCheckoutResult,
  type CheckoutPerson,
  type CheckoutProduct,
} from '../fixtures/scenario';
import { UnlockDriver } from './operator-unlock-driver';
import { recordTraffic } from './till-pairing-drivers';

export interface ApiSale {
  cashier: CheckoutPerson;
  buyer: CheckoutPerson;
  products: ReadonlyArray<[product: CheckoutProduct, amount: number]>;
}

export interface RecordedSale {
  id: number;
  value: { amount: number };
  from: { id: number };
  createdBy: { id: number };
}

export interface SentSale {
  key: string | undefined;
  authorization: string | undefined;
}

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
const VERIFY_READER_ID = 'tmr_verify_1';
let webhookSequence = 0;

async function postSignedStripeWebhook(event: Record<string, unknown>): Promise<void> {
  const { backendUrl } = getVerifyEnv();
  const payload = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET ?? '')
    .update(`${timestamp}.${payload}`)
    .digest('hex');
  const response = await fetch(`${backendUrl}/stripe/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Stripe-Signature': `t=${timestamp},v1=${signature}`,
    },
    body: payload,
  });
  expect(response.status).toBe(204);
}

export class SalesApi {
  private readonly till: ArrangedCheckoutResult;

  public constructor(till: ArrangedCheckoutResult) {
    this.till = till;
  }

  public async record(sale: ApiSale): Promise<number> {
    const response = await this.send(sale.cashier.id, '/transactions', 'POST', this.requestOf(sale));
    return ((await response.json()) as { id: number }).id;
  }

  public async recordOnSelfService(sale: ApiSale): Promise<number> {
    const { token: tillToken } = await scenario.arrangeTillToken({ posId: this.till.pos.id });
    const auth = await requestWithToken('/authentication/member/pin', tillToken, {
      method: 'POST',
      body: { memberId: sale.cashier.memberNumber, pin: sale.cashier.pin, posId: this.till.pos.id },
    });
    if (!auth.ok) {
      throw new Error(`POST /authentication/member/pin answered ${auth.status}: ${await auth.text()}`);
    }
    const { token } = (await auth.json()) as { token: string };
    const response = await requestWithToken('/transactions', token, {
      method: 'POST',
      body: this.requestOf(sale),
    });
    if (!response.ok) {
      throw new Error(`POST /transactions answered ${response.status}: ${await response.text()}`);
    }
    return ((await response.json()) as { id: number }).id;
  }

  public async correct(id: number, sale: ApiSale): Promise<void> {
    await this.send(this.till.adminId, `/transactions/${id}`, 'PUT', this.requestOf(sale));
  }

  public async remove(id: number): Promise<void> {
    await this.send(this.till.adminId, `/transactions/${id}`, 'DELETE');
  }

  public async balanceCents(person: CheckoutPerson): Promise<number> {
    const response = await this.send(this.till.adminId, `/balances/${person.id}`, 'GET');
    return ((await response.json()) as { amount: { amount: number } }).amount.amount;
  }

  public async posAccount(): Promise<{ userId: number; balanceCents: number }> {
    const { posUserId, token } = await scenario.arrangeTillToken({ posId: this.till.pos.id });
    const response = await requestWithToken('/balances', token, { method: 'GET' });
    if (!response.ok) {
      throw new Error(`GET /balances answered ${response.status}: ${await response.text()}`);
    }
    if (response.status === 204) return { userId: posUserId, balanceCents: 0 };
    const text = await response.text();
    if (!text) return { userId: posUserId, balanceCents: 0 };
    const { amount } = JSON.parse(text) as { amount: { amount: number } };
    return { userId: posUserId, balanceCents: amount.amount };
  }

  public async terminalPaymentState(id: number): Promise<string> {
    const { token } = await scenario.arrangeTillToken({ posId: this.till.pos.id });
    const response = await requestWithToken(`/terminal-payments/${id}`, token, { method: 'GET' });
    if (!response.ok) {
      throw new Error(
        `GET /terminal-payments/${id} answered ${response.status}: ${await response.text()}`,
      );
    }
    return ((await response.json()) as { state: string }).state;
  }

  public async all(): Promise<RecordedSale[]> {
    const { pos, adminId } = this.till;
    const response = await this.send(adminId, `/points-of-sale/${pos.id}/transactions`, 'GET');
    return ((await response.json()) as { records: RecordedSale[] }).records;
  }

  private requestOf({ cashier, buyer, products }: ApiSale) {
    const { pos, container } = this.till;
    const rows = products.map(([{ id, revision, priceCents }, amount]) => ({
      product: { id, revision },
      amount,
      totalPriceInclVat: euros(priceCents * amount),
    }));
    const total = euros(rows.reduce((sum, row) => sum + row.totalPriceInclVat.amount, 0));
    return {
      from: buyer.id,
      createdBy: cashier.id,
      pointOfSale: { id: pos.id, revision: pos.revision },
      totalPriceInclVat: total,
      subTransactions: [
        { to: pos.ownerId, container, totalPriceInclVat: total, subTransactionRows: rows },
      ],
    };
  }

  private async send(
    userId: number,
    path: string,
    method: string,
    body?: unknown,
  ): Promise<Response> {
    const { token } = await loginMockViaApi(userId);
    const response = await requestWithToken(path, token, { method, body });
    if (!response.ok) {
      throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`);
    }
    return response;
  }
}

export class CheckoutDriver extends UnlockDriver {
  private readonly checkoutPage: Page;
  private readonly connections = new Set<WebSocketRoute>();
  private readonly requests: string[];
  private readonly sentSales: SentSale[] = [];
  private isCut = false;

  public constructor(page: Page) {
    super(page);
    this.checkoutPage = page;
    this.requests = recordTraffic(page).requests;
    page.on('request', (request) => {
      if (request.method() !== 'POST' || !request.url().endsWith('/api/v1/transactions')) return;
      const { authorization, 'idempotency-key': key } = request.headers();
      this.sentSales.push({ key, authorization });
    });
  }

  public sent(): readonly SentSale[] {
    return this.sentSales;
  }

  public async countSounds(): Promise<void> {
    await this.checkoutPage.addInitScript(() => {
      const sounds: string[] = [];
      Object.assign(window, { sounds });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        sounds.push(new URL(this.src).pathname);
        return play.call(this);
      };
    });
  }

  public sounds(): Promise<string[]> {
    return this.checkoutPage.evaluate(() => (window as unknown as { sounds: string[] }).sounds);
  }

  public async openAs(posId: number, person: CheckoutPerson): Promise<void> {
    const { token } = await scenario.arrangeTillToken({ posId });
    await this.holdToken(token);
    await this.open();
    await this.expectLocked();
    await this.unlockAs(person);
    await expect(this.checkoutPage.getByTestId('product-grid')).toBeVisible();
  }

  public async unlockAs(person: CheckoutPerson): Promise<void> {
    await this.tap(`E${person.id}>${person.pin}`);
  }

  public async infoschermSays(body: string): Promise<void> {
    await this.checkoutPage.route('https://infoscherm.gewis.nl/**', (route) =>
      route.fulfill({
        contentType: 'text/plain',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body,
      }),
    );
  }

  public category(name: string): Locator {
    return this.checkoutPage
      .getByRole('group', { name: 'Categories' })
      .getByRole('button', { name, exact: true });
  }

  public async openDiagnostics(): Promise<Locator> {
    await this.checkoutPage.getByRole('button', { name: 'Settings', exact: true }).hover();
    await this.checkoutPage.mouse.down();
    await expect(
      this.dialog().getByRole('heading', { name: 'Developer options', exact: true }),
    ).toBeVisible();
    await this.checkoutPage.mouse.up();
    return this.dialog();
  }

  public async makeConnectionCuttable(): Promise<void> {
    await this.checkoutPage.routeWebSocket(/\/ws\/socket\.io/, (connection) => {
      if (this.isCut) {
        void connection.close();
        return;
      }
      connection.connectToServer();
      this.connections.add(connection);
    });
  }

  public async cutConnection(): Promise<void> {
    this.isCut = true;
    await Promise.all([...this.connections].map((connection) => connection.close()));
    this.connections.clear();
  }

  public restoreConnection(): void {
    this.isCut = false;
  }

  public salesLoads(posId: number): number {
    return this.requests.filter((request) =>
      request.startsWith(`GET /points-of-sale/${posId}/transactions`),
    ).length;
  }

  public sales(): Locator {
    return this.checkoutPage.getByTestId('sale');
  }

  public notLive(): Locator {
    return this.checkoutPage.getByText(/^Not live/);
  }

  public async expectLiveWith(count: number): Promise<void> {
    if (count === 0) await expect(this.text('Nothing sold yet.')).toBeVisible();
    await expect(this.sales()).toHaveCount(count);
    await expect(this.notLive()).toHaveCount(0);
  }

  public tile(name: string): Locator {
    return this.checkoutPage.locator(`[data-product="${name}"]`);
  }

  public tiles(): Locator {
    return this.checkoutPage.locator('[data-product]');
  }

  public dock(): Locator {
    return this.checkoutPage.getByTestId('quick-buy-dock');
  }

  public dockSpots(): Locator {
    return this.dock().getByTestId('quick-buy-spot');
  }

  public dockButton({ name }: CheckoutProduct): Locator {
    return this.dock().getByRole('button', { name: new RegExp(`^${name}, `) });
  }

  public async expectDock(...products: (CheckoutProduct | null)[]): Promise<void> {
    await expect(this.dock()).toHaveAttribute('aria-busy', 'false');
    const spots = Array.from(
      { length: 6 },
      (_, spot) => new RegExp(`^${products[spot]?.name ?? ''}\\d*$`),
    );
    await expect(this.dockSpots()).toHaveText(spots);
  }

  public dockLoads(): number {
    return this.requests.filter((request) => request.includes('/quick-buy')).length;
  }

  public lines(): Locator {
    return this.checkoutPage.getByTestId('order-line');
  }

  public buyer(): Locator {
    return this.checkoutPage.getByTestId('buyer');
  }

  public picker(): Locator {
    return this.checkoutPage.getByRole('dialog', { name: /^(Choose a buyer|Kies een koper)$/ });
  }

  public buyerRows(): Locator {
    return this.checkoutPage.getByTestId('buyer-row');
  }

  public buyerNames(): Locator {
    return this.checkoutPage.getByTestId('buyer-name');
  }

  public async openPicker(): Promise<void> {
    await this.buyer().click();
    await expect(this.picker().getByRole('textbox')).toBeFocused();
  }

  public async searchBuyer(text: string): Promise<void> {
    await this.checkoutPage.keyboard.type(text);
    await expect(this.picker().getByTestId('buyer-results')).toHaveAttribute('aria-busy', 'false');
  }

  public async pickBuyer(person: CheckoutPerson, search = String(person.memberNumber)): Promise<void> {
    await this.openPicker();
    await this.searchBuyer(search);
    await this.buyerRows().filter({ hasText: String(person.memberNumber) }).click();
    await expect(this.picker()).toHaveCount(0);
    await expect(this.buyer()).toContainText(person.name);
  }

  public async order(...products: CheckoutProduct[]): Promise<void> {
    for (const { name } of products) await this.checkoutPage.locator(`[data-product="${name}"]`).click();
  }

  public checkoutButton(): Locator {
    return this.checkoutPage.getByRole('button', {
      name: /^(Checkout|Afrekenen|Charge someone|Kies een koper|Cancel \(\d\)|Annuleren \(\d\))$/,
    });
  }

  public payByCardButton(): Locator {
    return this.checkoutPage.getByRole('button', {
      name: /^(Pay by card|Betalen met pin)$/,
    });
  }

  public cardPaymentView(): Locator {
    return this.checkoutPage.getByTestId('card-payment');
  }

  public async tapProductOnceCardPaymentCloses(product: string): Promise<void> {
    await this.checkoutPage.evaluate((name) => {
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-testid="card-payment"]')) return;
        observer.disconnect();
        const target = document.querySelector<HTMLElement>(`[data-product="${name}"]`);
        target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
        document.body.dataset.lateTap = target ? 'sent' : 'missed';
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }, product);
  }

  public async startCardPaymentAs(person: CheckoutPerson): Promise<number> {
    await this.payByCardButton().click();
    await expect(this.cashierPicker().getByTestId('cashier-names')).toBeVisible();
    const created = this.checkoutPage.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/api/v1/terminal-payments'),
    );
    const started = this.checkoutPage.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        /\/api\/v1\/terminal-payments\/\d+\/start$/.test(response.url()),
    );
    await this.cashier(person.name).click();
    const createResponse = await created;
    expect(createResponse.status()).toBe(201);
    const { id } = (await createResponse.json()) as { id: number };
    expect((await started).status()).toBe(204);
    return id;
  }

  public lastTerminalPaymentIntentId(): string {
    const { stripeProcessingFile } = getVerifyEnv();
    const intentFile = path.join(path.dirname(stripeProcessingFile), 'last-terminal-pi.txt');
    if (!stripeProcessingFile || !existsSync(intentFile)) {
      throw new Error(`Missing terminal payment intent file at ${intentFile}`);
    }
    const stripeId = readFileSync(intentFile, 'utf8').trim();
    if (!stripeId) throw new Error(`Empty terminal payment intent file at ${intentFile}`);
    return stripeId;
  }

  public async deliverTerminalWebhook(
    stripeId: string,
    outcome: 'declined' | 'succeeded',
    readerId = VERIFY_READER_ID,
  ): Promise<void> {
    const service = process.env.NAME;
    if (outcome === 'declined') {
      await postSignedStripeWebhook({
        id: `evt_${stripeId}_payment_failed_${++webhookSequence}`,
        type: 'payment_intent.payment_failed',
        data: { object: { id: stripeId, metadata: { service } } },
      });
      await postSignedStripeWebhook({
        id: `evt_${stripeId}_action_failed_${++webhookSequence}`,
        type: 'terminal.reader.action_failed',
        data: {
          object: {
            id: readerId,
            object: 'terminal.reader',
            action: {
              type: 'process_payment_intent',
              status: 'failed',
              failure_code: 'card_declined',
              process_payment_intent: { payment_intent: stripeId },
            },
          },
        },
      });
      return;
    }
    await postSignedStripeWebhook({
      id: `evt_${stripeId}_succeeded_${++webhookSequence}`,
      type: 'payment_intent.succeeded',
      data: { object: { id: stripeId, metadata: { service } } },
    });
  }

  public cashierPicker(): Locator {
    return this.checkoutPage.getByRole('dialog', { name: /^(Who is selling\?|Wie verkoopt\?)$/ });
  }

  public cashier(name: string): Locator {
    return this.cashierPicker().getByRole('button', { name, exact: true });
  }

  public async openCashierPicker(): Promise<void> {
    await this.checkoutButton().click();
    await expect(this.cashierPicker().getByTestId('cashier-names')).toBeVisible();
  }

  public async chargeAs(person: CheckoutPerson): Promise<void> {
    await this.openCashierPicker();
    await this.cashier(person.name).click();
  }

  public async expectReadyForNextOrder(): Promise<void> {
    await expect(this.lines()).toHaveCount(0);
    await expect(this.buyer()).toHaveText('No one');
    await expect(this.cashierPicker()).toHaveCount(0);
  }

  public async removeLine(product: CheckoutProduct): Promise<void> {
    await this.checkoutPage.getByRole('button', { name: `Remove one ${product.name}` }).click();
  }
}
