import { expect, test, type Page, type Route } from '@playwright/test';
import { BadWifi } from '../../drivers/bad-wifi';
import { CheckoutDriver, SalesApi } from '../../drivers/checkout-driver';
import { scenario } from '../../fixtures/scenario';

const NOTICED = { timeout: 30_000 };
const RECOVERY = { timeout: 25_000 };
const SALES_ENDPOINT = '**/api/v1/transactions';
const CHECKING = 'Checking whether the transaction was completed';

async function openTill(page: Page, who: 'bob' | 'mila' = 'bob') {
  await scenario.reset();
  const till = await scenario.arrangeCheckout({ selfService: who === 'mila' });
  const wifi = new BadWifi(page);
  await wifi.install();
  const driver = new CheckoutDriver(page);
  await driver.countSounds();
  await driver.openAs(till.pos.id, who === 'mila' ? till.buyers.mila : till.cashiers.bob);
  const api = new SalesApi(till);
  const offlineNotice = driver.heading('No connection');
  const amounts = async () => (await api.all()).map(({ value }) => value.amount);
  return { till, driver, wifi, api, offlineNotice, amounts };
}

async function loseAnswers(route: Route): Promise<void> {
  await route.fetch();
  await route.abort('connectionreset');
}

test.describe('pos/bad-connection', () => {
  test.describe.configure({ timeout: 120_000 });

  test('an idle staffed till says it is offline and opens again by itself', async ({ page }) => {
    const { till, driver, wifi, api, offlineNotice } = await openTill(page);
    await driver.expectLiveWith(0);
    await wifi.turnOff();
    await expect(offlineNotice).toBeVisible(NOTICED);
    await api.record({
      cashier: till.cashiers.alice,
      buyer: till.buyers.elias,
      products: [[till.products.cola, 1]],
    });
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await expect(page.getByTestId('product-grid')).toBeVisible();
    await expect(driver.sales()).toHaveCount(1, RECOVERY);
    await expect(driver.notLive()).toHaveCount(0, RECOVERY);
  });

  test('an order and its buyer survive an outage and can be sold after it', async ({ page }) => {
    const { till, driver, wifi, offlineNotice, amounts } = await openTill(page);
    await driver.order(till.products.cola, till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await wifi.turnOff();
    await expect(offlineNotice).toBeVisible(NOTICED);
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await expect(driver.lines().getByTestId('line-count')).toHaveText('2');
    await expect(driver.buyer()).toContainText(till.buyers.elias.name);
    await driver.chargeAs(till.cashiers.alice);
    await driver.expectReadyForNextOrder();
    expect(await amounts()).toEqual([220]);
  });

  test('a dropout of five seconds does not interrupt an order', async ({ page }) => {
    const { till, driver, wifi, offlineNotice, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await wifi.turnOff();
    await page.waitForTimeout(5_000);
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await expect(driver.lines()).toHaveCount(1);
    await driver.chargeAs(till.cashiers.alice);
    await driver.expectReadyForNextOrder();
    expect(await amounts()).toEqual([110]);
  });

  test('a sale made as the wifi drops is recorded once when it returns', async ({ page }) => {
    const { till, driver, wifi, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await driver.openCashierPicker();
    await wifi.turnOff();
    await driver.cashier(till.cashiers.alice.name).click();
    await expect(page.getByText(CHECKING)).toBeVisible();
    await page.waitForTimeout(20_000);
    await expect(page.getByText(CHECKING)).toBeVisible();
    await expect(driver.lines()).toHaveCount(1);
    expect(await amounts()).toEqual([]);
    await wifi.restore();
    await driver.expectReadyForNextOrder();
    expect(await amounts()).toEqual([110]);
    expect(new Set(driver.sent().map(({ key }) => key)).size).toBe(1);
  });

  test('while a sale is checked during an outage the till says there is no connection', async ({
    page,
  }, testInfo) => {
    const { till, driver, wifi } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await driver.openCashierPicker();
    await wifi.turnOff();
    await driver.cashier(till.cashiers.alice.name).click();
    await expect(page.getByText(CHECKING)).toBeVisible();
    await expect(page.getByText('No connection. This continues by itself.')).toBeVisible(NOTICED);
    await driver.saveProof(`bad-connection-checking-${testInfo.project.name}`);
  });

  test('three lost answers in a row still charge once', async ({ page }) => {
    const { till, driver, api, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await page.route(SALES_ENDPOINT, loseAnswers, { times: 3 });
    await driver.chargeAs(till.cashiers.alice);
    await expect(page.getByText(CHECKING)).toBeVisible();
    await expect(driver.lines()).toHaveCount(0, RECOVERY);
    expect(await amounts()).toEqual([110]);
    expect(driver.sent()).toHaveLength(4);
    expect(await api.balanceCents(till.buyers.elias)).toBe(2000 - 110);
  });

  test('a till whose wifi goes silent says so while an order is open', async ({ page }) => {
    const { till, driver, wifi, offlineNotice } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    wifi.goSilent();
    await expect(offlineNotice).toBeVisible({ timeout: 45_000 });
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await expect(driver.lines()).toHaveCount(1);
  });

  test('a sale sent into silent wifi is recorded once', async ({ page }) => {
    const { till, driver, wifi, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await driver.openCashierPicker();
    wifi.goSilent();
    await driver.cashier(till.cashiers.alice.name).click();
    await expect(page.getByText(CHECKING)).toBeVisible({ timeout: 15_000 });
    await wifi.restore();
    await expect(driver.lines()).toHaveCount(0, RECOVERY);
    await driver.expectReadyForNextOrder();
    expect(await amounts()).toEqual([110]);
  });

  test('a buyer search without an answer says so and offers another try', async ({ page }) => {
    const { till, driver, wifi } = await openTill(page);
    await driver.order(till.products.cola);
    wifi.goSilent();
    await driver.openPicker();
    await page.keyboard.type('elias');
    await expect(
      driver.picker().getByRole('button', { name: 'Try again' }).or(driver.heading('No connection')),
    ).toBeVisible({ timeout: 45_000 });
  });

  test('ten sales over wifi that keeps failing are each recorded once', async ({ page }) => {
    const { till, driver, amounts } = await openTill(page);
    const { cola, blond } = till.products;
    let request = 0;
    await page.route(SALES_ENDPOINT, (route) => {
      request += 1;
      if (request % 4 === 1) return route.abort('connectionreset');
      if (request % 4 === 2) return loseAnswers(route);
      return route.fallback();
    });
    const expected: number[] = [];
    for (let sale = 0; sale < 10; sale += 1) {
      const product = sale % 2 === 0 ? cola : blond;
      expected.unshift(product.priceCents);
      await driver.order(product);
      await driver.pickBuyer(sale % 3 === 0 ? till.buyers.elias : till.buyers.mila);
      await driver.chargeAs(till.cashiers.alice);
      await expect(driver.lines()).toHaveCount(0, RECOVERY);
      await driver.expectReadyForNextOrder();
    }
    expect(await amounts()).toEqual(expected);
    expect(driver.sent().length).toBeGreaterThan(10);
    await expect(driver.sales()).toHaveCount(10);
  });

  test('a slow connection never turns a double tap into two sales', async ({ page }) => {
    const { till, driver, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await page.route('**/api/**', async (route) => {
      await page.waitForTimeout(3_000);
      await route.fallback();
    });
    await driver.checkoutButton().click();
    await driver.cashier(till.cashiers.alice.name).dblclick({ timeout: 15_000 });
    await expect(driver.lines()).toHaveCount(0, RECOVERY);
    expect(await amounts()).toEqual([110]);
    expect(driver.sent()).toHaveLength(1);
  });

  test('a locked buyer is still locked after an outage', async ({ page }) => {
    const { till, driver, wifi, offlineNotice } = await openTill(page);
    await driver.pickBuyer(till.buyers.elias);
    await page.getByRole('button', { name: 'Keep this buyer after the sale' }).click();
    await wifi.turnOff();
    await expect(offlineNotice).toBeVisible(NOTICED);
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await expect(driver.buyer()).toContainText(till.buyers.elias.name);
  });

  test('a card paid during an outage is noticed when the wifi returns', async ({
    page,
  }, testInfo) => {
    const { till, driver, wifi, api } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.startCardPaymentAs(till.cashiers.alice);
    const intent = driver.lastTerminalPaymentIntentId();
    await wifi.turnOff();
    await driver.deliverTerminalWebhook(intent, 'succeeded');
    await page.waitForTimeout(20_000);
    await expect(driver.cardPaymentView()).toBeVisible();
    await expect(
      page.getByText('No connection. If the guest pays, this shows by itself.'),
    ).toBeVisible(NOTICED);
    await driver.saveProof(`bad-connection-card-${testInfo.project.name}`);
    await expect(driver.lines()).toHaveCount(1);
    await wifi.restore();
    await expect(driver.lines()).toHaveCount(0, RECOVERY);
    await expect(page.getByText(/^Card payment received/)).toBeVisible();
    expect(await api.all()).toHaveLength(1);
  });

  test('a member whose sale cannot be confirmed is told after the outage', async ({ page }) => {
    const { till, driver, wifi, amounts } = await openTill(page, 'mila');
    await driver.order(till.products.cola);
    await page.route(
      SALES_ENDPOINT,
      async (route) => {
        await route.fetch();
        await wifi.turnOff();
        await route.abort('internetdisconnected');
      },
      { times: 1 },
    );
    await driver.checkoutButton().click();
    await expect(page.getByText(CHECKING)).toBeVisible({ timeout: 10_000 });
    await expect(driver.heading('No connection')).toBeVisible(NOTICED);
    await wifi.restore();
    await expect(page.getByText(/^We could not confirm your purchase/)).toBeVisible(RECOVERY);
    expect(await amounts()).toEqual([110]);
  });

  test('a sale confirmed after an outage is announced to the cashier', async ({ page }) => {
    const { till, driver, wifi, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await driver.openCashierPicker();
    await wifi.turnOff();
    await driver.cashier(till.cashiers.alice.name).click();
    await expect(page.getByText(CHECKING)).toBeVisible();
    await page.waitForTimeout(20_000);
    await wifi.restore();
    await expect(
      page.getByText(`Transaction complete: ${till.buyers.elias.name}, €1.10`),
    ).toBeVisible(RECOVERY);
    expect(await amounts()).toEqual([110]);
  });

  test('stopping the check in an outage leaves the saved sale in the history', async ({
    page,
  }) => {
    const { till, driver, wifi, offlineNotice, amounts } = await openTill(page);
    await driver.order(till.products.cola);
    await driver.pickBuyer(till.buyers.elias);
    await page.route(
      SALES_ENDPOINT,
      async (route) => {
        await route.fetch();
        await wifi.turnOff();
        await route.abort('internetdisconnected');
      },
      { times: 1 },
    );
    await driver.chargeAs(till.cashiers.alice);
    await expect(page.getByText(CHECKING)).toBeVisible();
    await page.waitForTimeout(16_000);
    await page.getByRole('button', { name: 'Stop checking' }).click();
    await expect(offlineNotice).toBeVisible();
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await expect(driver.sales()).toHaveCount(1, RECOVERY);
    expect(await amounts()).toEqual([110]);
    await expect(page.getByText(/^Look in the recent sales first/)).toBeVisible();
  });
});

test.describe('pos/bad-connection with the stored page', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ serviceWorkers: 'allow' });

  test('a till reloaded during an outage says so, stays paired and continues by itself', async ({
    page,
  }, testInfo) => {
    const { till, driver, wifi, offlineNotice } = await openTill(page);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await wifi.turnOff();
    await page.reload();
    await expect(offlineNotice).toBeVisible(NOTICED);
    await driver.saveProof(`bad-connection-reloaded-${testInfo.project.name}`);
    await wifi.restore();
    await expect(offlineNotice).toHaveCount(0, RECOVERY);
    await driver.expectLocked();
    await expect(page.getByText(till.pos.name).first()).toBeVisible();
  });

  test('the stored page holds nothing from the API', async ({ page }) => {
    await openTill(page);
    const stored = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      const caches = await window.caches.keys();
      const requests = await Promise.all(
        caches.map(async (name) => (await window.caches.open(name)).keys()),
      );
      return requests.flat().map(({ url }) => new URL(url).pathname);
    });
    expect(stored).toContain('/');
    expect(stored.filter((path) => !/^\/(assets\/.+|favicon\.\w+|apple-touch-icon\.png)?$/.test(path))).toEqual([]);
  });
});
