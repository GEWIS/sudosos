import { expect, test, type Browser, type Page } from '@playwright/test';
import { CheckoutDriver, SalesApi } from '../../drivers/checkout-driver';
import { scenario, type ArrangedCheckoutResult } from '../../fixtures/scenario';

const RECOVERY = { timeout: 25_000 };
const PUSHED = { timeout: 1_000 };

async function openTwoTills(page: Page, browser: Browser) {
  await scenario.reset();
  const till: ArrangedCheckoutResult = await scenario.arrangeCheckout();
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const first = new CheckoutDriver(page);
  const second = new CheckoutDriver(await context.newPage());
  await second.makeConnectionCuttable();
  await first.openAs(till.pos.id, till.cashiers.alice);
  await second.openAs(till.pos.id, till.cashiers.bob);
  await first.expectLiveWith(0);
  await second.expectLiveWith(0);
  return { till, first, second, api: new SalesApi(till), close: () => context.close() };
}

test.describe('pos/checkout', () => {
  test.describe.configure({ timeout: 90_000 });

  test("S4: two tills on one point of sale show each other's sales", async ({
    page,
    browser,
  }, testInfo) => {
    const { till, first, second, api, close } = await openTwoTills(page, browser);
    const { colaZero, blond } = till.products;
    const loads = () => [first, second].map((driver) => driver.salesLoads(till.pos.id));
    const loadsBefore = loads();
    expect(Math.min(...loadsBefore)).toBeGreaterThan(0);

    await api.record({
      cashier: till.cashiers.alice,
      buyer: till.buyers.elias,
      products: [
        [colaZero, 3],
        [blond, 1],
      ],
    });
    for (const driver of [second, first]) {
      await expect(driver.sales()).toHaveCount(1, PUSHED);
      const sale = driver.sales().first();
      await expect(sale).toContainText(till.buyers.elias.name);
      await expect(sale).toContainText(`by ${till.cashiers.alice.name}`);
      await expect(sale).toContainText('3x Cola Zero');
      await expect(sale).toContainText('1x Blond');
      await expect(sale).toContainText('€5.55');
    }

    await api.record({
      cashier: till.cashiers.bob,
      buyer: till.buyers.mila,
      products: [[blond, 1]],
    });
    for (const driver of [second, first]) {
      await expect(driver.sales()).toHaveCount(2, PUSHED);
      await expect(driver.sales().first()).toContainText(till.buyers.mila.name);
      await expect(driver.notLive()).toHaveCount(0);
    }
    expect(loads()).toEqual(loadsBefore);
    expect(await api.all()).toHaveLength(2);
    await second.saveProof(`checkout-s4-live-sales-${testInfo.project.name}`);
    await close();
  });

  test('S5: a till that lost its connection catches up', async ({ page, browser }, testInfo) => {
    const { till, first, second, api, close } = await openTwoTills(page, browser);
    const { colaZero, blond } = till.products;

    await second.cutConnection();
    await expect(second.notLive()).toBeVisible();
    const alice = till.cashiers.alice;
    await api.record({ cashier: alice, buyer: till.buyers.elias, products: [[colaZero, 1]] });
    await api.record({ cashier: alice, buyer: till.buyers.mila, products: [[blond, 1]] });
    await expect(first.sales()).toHaveCount(2, PUSHED);
    await expect(second.notLive()).toBeVisible();
    await second.saveProof(`checkout-s5-not-live-${testInfo.project.name}`);

    second.restoreConnection();
    await expect(second.notLive()).toHaveCount(0, RECOVERY);
    await expect(second.sales()).toHaveCount(2);
    await expect(second.sales().first()).toContainText(till.buyers.mila.name);
    await expect(second.sales().last()).toContainText(till.buyers.elias.name);

    await api.record({ cashier: alice, buyer: till.buyers.robin, products: [[colaZero, 1]] });
    await expect(second.sales()).toHaveCount(3, PUSHED);
    await expect(second.sales().first()).toContainText(till.buyers.robin.name);
    await close();
  });

  test('S6: a corrected or deleted sale changes on both tills', async ({ page, browser }) => {
    const { till, first, second, api, close } = await openTwoTills(page, browser);
    const { colaZero, blond } = till.products;
    const { alice } = till.cashiers;
    const { elias, mila } = till.buyers;
    const corrected = await api.record({ cashier: alice, buyer: elias, products: [[colaZero, 3]] });
    const deleted = await api.record({ cashier: alice, buyer: mila, products: [[blond, 1]] });
    for (const driver of [first, second]) await expect(driver.sales()).toHaveCount(2);
    const loads = () => [first, second].map((driver) => driver.salesLoads(till.pos.id));
    const loadsBefore = loads();
    expect(Math.min(...loadsBefore)).toBeGreaterThan(0);

    await api.correct(corrected, { cashier: alice, buyer: elias, products: [[colaZero, 2]] });
    await api.remove(deleted);
    for (const driver of [first, second]) {
      await expect(driver.sales()).toHaveCount(1, PUSHED);
      await expect(driver.sales()).toContainText(elias.name);
      await expect(driver.sales()).toContainText('2x Cola Zero');
      await expect(driver.sales()).toContainText('€2.20');
    }
    expect(loads()).toEqual(loadsBefore);
    expect((await api.all()).map(({ id, value }) => [id, value.amount])).toEqual([[corrected, 220]]);
    await close();
  });
});
