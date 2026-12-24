import { expect, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import {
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

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

export class SalesApi {
  private readonly till: ArrangedCheckoutResult;

  public constructor(till: ArrangedCheckoutResult) {
    this.till = till;
  }

  public async record(sale: ApiSale): Promise<number> {
    const response = await this.send(sale.cashier.id, '/transactions', 'POST', this.requestOf(sale));
    return ((await response.json()) as { id: number }).id;
  }

  public async correct(id: number, sale: ApiSale): Promise<void> {
    await this.send(this.till.adminId, `/transactions/${id}`, 'PUT', this.requestOf(sale));
  }

  public async remove(id: number): Promise<void> {
    await this.send(this.till.adminId, `/transactions/${id}`, 'DELETE');
  }

  public async all(): Promise<Array<{ id: number; value: { amount: number } }>> {
    const { pos, adminId } = this.till;
    const response = await this.send(adminId, `/points-of-sale/${pos.id}/transactions`, 'GET');
    return ((await response.json()) as { records: Array<{ id: number; value: { amount: number } }> })
      .records;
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
  private isCut = false;

  public constructor(page: Page) {
    super(page);
    this.checkoutPage = page;
    this.requests = recordTraffic(page).requests;
  }

  public async openAs(posId: number, person: CheckoutPerson): Promise<void> {
    const { token } = await scenario.arrangeTillToken({ posId });
    await this.holdToken(token);
    await this.open();
    await this.expectLocked();
    await this.tap(`E${person.id}>${person.pin}`);
    await expect(this.checkoutPage.getByTestId('product-grid')).toBeVisible();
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
    await this.buyerRows().filter({ hasText: person.name }).click();
    await expect(this.picker()).toHaveCount(0);
    await expect(this.buyer()).toHaveText(person.name);
  }

  public async removeLine(product: CheckoutProduct): Promise<void> {
    await this.checkoutPage.getByRole('button', { name: `Remove one ${product.name}` }).click();
  }
}
