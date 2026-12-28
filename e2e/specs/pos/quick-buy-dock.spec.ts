import { expect, test, type Page } from '@playwright/test';
import { CheckoutDriver, SalesApi } from '../../drivers/checkout-driver';
import { ProfileDriver } from '../../drivers/profile-driver';
import { scenario, type ArrangedQuickBuyResult, type CheckoutPerson } from '../../fixtures/scenario';

type ProductKey = keyof ArrangedQuickBuyResult['products'];
type Counts = Partial<Record<ProductKey, number>>;
type Buyer = keyof ArrangedQuickBuyResult['buyers'];

const USUALS: Counts = { cola: 24, blond: 20, ipa: 16, chips: 12, fanta: 8, water: 4 };
const SIX_OTHERS: Buyer[] = ['elias', 'nora', 'zoe', 'zoeJanssens', 'anna', 'wilhelmina'];

async function newestSale(api: SalesApi) {
  const sales = await api.all();
  return sales.reduce((newest, sale) => (sale.id > newest.id ? sale : newest));
}

async function openBar(page: Page) {
  await scenario.reset();
  const till = await scenario.arrangeQuickBuy();
  const driver = new CheckoutDriver(page);
  const api = new SalesApi(till);
  const bought = (counts: Counts, ...buyers: Buyer[]) =>
    scenario.arrangeQuickBuyPurchases(
      till,
      buyers.flatMap((buyer) =>
        (Object.entries(counts) as [ProductKey, number][]).map(([product, count]) => ({
          buyerId: till.buyers[buyer].id,
          product,
          count,
        })),
      ),
    );
  const savedSpots = async (person: CheckoutPerson | null) =>
    (await scenario.inspectQuickBuy(till.pos.id)).spots
      .filter(({ userId }) => userId === (person?.id ?? null))
      .map(({ spot, productId }) => [spot, productId]);
  const saveDockOf = async (person: CheckoutPerson, product: ProductKey) => {
    await api.recordOnSelfService({
      cashier: person,
      buyer: person,
      products: [[till.products[product], 1]],
    });
    await expect.poll(() => savedSpots(person)).not.toEqual([]);
  };
  return { till, driver, api, bought, savedSpots, saveDockOf };
}

test.describe('pos/quick-buy-dock', () => {
  test.describe.configure({ timeout: 90_000 });

  test('S1: a regular finds their usual products and buys one with a single tap', async ({
    page,
  }, testInfo) => {
    const { till, driver, api, bought, savedSpots } = await openBar(page);
    const { cola, blond, ipa, chips, fanta, water } = till.products;
    const { mila } = till.buyers;
    await bought(USUALS, 'mila');
    const before = await newestSale(api);

    await driver.openAs(till.pos.id, mila);
    await driver.expectDock(cola, blond, ipa, chips, fanta, water);
    await expect(page.getByRole('region', { name: 'Your usuals' })).toBeVisible();
    await driver.saveProof(`quick-buy-s1-dock-${testInfo.project.name}`);
    expect(await savedSpots(mila)).toEqual([]);

    await driver.dockButton(cola).click();
    await expect(driver.dockButton(cola).getByTestId('tile-count')).toHaveText('1');
    await expect(driver.tile(cola.name).getByTestId('tile-count')).toHaveText('1');
    await driver.saveProof(`quick-buy-s1-in-order-${testInfo.project.name}`);

    await driver.checkoutButton().click();
    await expect(page.getByText(`Transaction complete: ${mila.name}, €1.10`)).toBeVisible({
      timeout: 10_000,
    });
    await driver.expectLocked();

    const newest = await newestSale(api);
    expect(newest.id).toBe(before.id + 1);
    expect([newest.value.amount, newest.from.id, newest.createdBy.id]).toEqual([
      110,
      mila.id,
      mila.id,
    ]);
    await expect
      .poll(() => savedSpots(mila))
      .toEqual([cola, blond, ipa, chips, fanta, water].map(({ id }, spot) => [spot, id]));
  });

  test('S2: a new favorite takes only the spot of the product that left', async ({ page }, testInfo) => {
    const { till, driver, bought, savedSpots, saveDockOf } = await openBar(page);
    const { cola, blond, ipa, chips, fanta, toastie } = till.products;
    const { mila } = till.buyers;
    await bought(USUALS, 'mila');
    await saveDockOf(mila, 'cola');
    const saved = await savedSpots(mila);
    await bought({ toastie: 7 }, 'mila');

    await driver.openAs(till.pos.id, mila);
    await driver.expectDock(cola, blond, ipa, chips, fanta, toastie);
    await driver.saveProof(`quick-buy-s2-newcomer-${testInfo.project.name}`);
    expect(await savedSpots(mila)).toEqual(saved);
  });

  test('S3: the dock does not change during an order', async ({ page }) => {
    const { till, driver, api, bought, savedSpots, saveDockOf } = await openBar(page);
    const { cola, colaZero, blond, ipa, chips, fanta, water, toastie } = till.products;
    const { mila, elias } = till.buyers;
    const usuals = [cola, blond, ipa, chips, fanta, water];
    await bought(USUALS, 'mila');
    await saveDockOf(mila, 'cola');
    const saved = await savedSpots(mila);

    await driver.openAs(till.pos.id, mila);
    await driver.expectDock(...usuals);
    const place = await driver.dock().boundingBox();
    const expectSameDock = async () => {
      await driver.expectDock(...usuals);
      expect(await driver.dock().boundingBox()).toEqual(place);
    };

    await page.getByTestId('product-grid').hover();
    await page.mouse.wheel(0, 400);
    await expectSameDock();
    const search = page.getByRole('textbox', { name: 'Product name' });
    await search.fill('co');
    await expect(driver.tiles()).toHaveCount(2);
    await expectSameDock();
    await driver.order(colaZero);
    await expectSameDock();
    await search.press('Escape');
    await driver.category('Snacks').click();
    await expectSameDock();

    for (let sold = 0; sold < 5; sold += 1) {
      await api.recordOnSelfService({ cashier: elias, buyer: elias, products: [[toastie, 1]] });
    }
    await driver.dockButton(blond).click();
    await expect(driver.lines()).toHaveCount(2);
    await expectSameDock();
    expect(driver.dockLoads()).toBe(1);
    expect(await savedSpots(mila)).toEqual(saved);
  });

  test('S4: a member who did not allow data processing sees popular products', async ({
    page,
  }, testInfo) => {
    const { till, driver, api, bought, savedSpots } = await openBar(page);
    const { cola, blond, ipa, chips, fanta, toastie } = till.products;
    const { robin } = till.buyers;
    await bought({ water: 20 }, 'robin');
    await bought({ cola: 1, blond: 1, ipa: 1, chips: 1, fanta: 1, toastie: 1 }, ...SIX_OTHERS);

    await driver.openAs(till.pos.id, robin);
    await expect(page.getByRole('region', { name: 'Popular here' })).toBeVisible();
    await expect(driver.dock().getByRole('button')).toHaveCount(6);
    for (const product of [cola, blond, ipa, chips, fanta, toastie]) {
      await expect(driver.dockButton(product)).toBeVisible();
    }
    await driver.saveProof(`quick-buy-s4-popular-${testInfo.project.name}`);

    await api.recordOnSelfService({ cashier: robin, buyer: robin, products: [[cola, 1]] });
    await expect.poll(() => savedSpots(null)).toHaveLength(6);
    expect(await savedSpots(robin)).toEqual([]);
  });

  test('S5: withdrawing consent deletes the personal dock at once', async ({ page, browser }, testInfo) => {
    const { till, driver, bought, savedSpots, saveDockOf } = await openBar(page);
    const { nachos } = till.products;
    const { mila } = till.buyers;
    await bought(USUALS, 'mila');
    await bought({ nachos: 1 }, ...SIX_OTHERS);
    await saveDockOf(mila, 'cola');
    expect(await savedSpots(mila)).toHaveLength(6);

    const context = await browser.newContext();
    const wallet = new ProfileDriver(await context.newPage());
    await wallet.signInMock(mila.id);
    await wallet.openProfile();
    await wallet.loaded();
    await wallet.openSetting('Data use');
    await wallet.consentSwitch().click();
    await expect(wallet.consentDialog()).toContainText('your usual products at the till will be deleted');
    const stopped = await wallet.saveConsent(() =>
      wallet.consentDialog().getByRole('button', { name: 'Stop', exact: true }).click(),
    );
    expect(stopped.status()).toBe(200);
    await context.close();
    expect(await savedSpots(mila)).toEqual([]);

    await driver.openAs(till.pos.id, mila);
    await driver.expectDock(nachos);
    await expect(page.getByRole('region', { name: 'Popular here' })).toBeVisible();
    await driver.saveProof(`quick-buy-s5-withdrawn-${testInfo.project.name}`);
  });

  test('S6: what only a few people buy never shows as popular', async ({ page }) => {
    const { till, driver, bought } = await openBar(page);
    await bought({ radler: 5 }, 'elias', 'nora', 'zoe', 'anna');
    await bought({ cola: 1 }, 'elias', 'nora', 'zoe', 'anna', 'wilhelmina');

    await driver.openAs(till.pos.id, till.buyers.robin);
    await driver.expectDock(till.products.cola);
  });

  test('S7: a product the member cannot afford stays in its spot', async ({ page }, testInfo) => {
    const { till, driver, api, bought } = await openBar(page);
    const { bitterballen, water } = till.products;
    await bought({ bitterballen: 6, water: 3 }, 'nora');
    const before = (await api.all()).length;

    await driver.openAs(till.pos.id, till.buyers.nora);
    await driver.expectDock(bitterballen, water);
    await expect(driver.dockButton(bitterballen)).toHaveAttribute('aria-disabled', 'true');
    await expect(driver.dockButton(water)).toHaveAttribute('aria-disabled', 'false');
    await driver.dockButton(bitterballen).dispatchEvent('click');

    const message = page.getByText('€2.60 left, Bitterballen costs €4.25');
    await expect(message).toBeVisible();
    const messageBox = (await message.boundingBox())!;
    const dockBox = (await driver.dock().boundingBox())!;
    expect(messageBox.y + messageBox.height).toBeLessThanOrEqual(dockBox.y);
    await driver.saveProof(`quick-buy-s7-too-expensive-${testInfo.project.name}`);
    await expect(driver.lines()).toHaveCount(0);
    expect(await api.all()).toHaveLength(before);
  });

  test('S8: charging someone else does not reveal or change a dock', async ({ page }, testInfo) => {
    const { till, driver, api, bought, savedSpots, saveDockOf } = await openBar(page);
    const { cola, blond, ipa, chips, fanta, water } = till.products;
    const { mila, elias } = till.buyers;
    const usuals = [cola, blond, ipa, chips, fanta, water];
    await bought(USUALS, 'mila');
    await bought({ toastie: 9, radler: 6 }, 'elias');
    await saveDockOf(mila, 'cola');
    await saveDockOf(elias, 'toastie');
    const saved = [await savedSpots(mila), await savedSpots(elias)];

    await driver.openAs(till.pos.id, mila);
    await driver.expectDock(...usuals);
    await driver.pickBuyer(elias);
    await driver.expectDock(...usuals);
    await driver.dockButton(cola).click();
    await driver.saveProof(`quick-buy-s8-charging-other-${testInfo.project.name}`);
    await driver.checkoutButton().click();
    await expect(page.getByText(`Transaction complete: ${elias.name}, €1.10`)).toBeVisible({
      timeout: 10_000,
    });
    await driver.expectLocked();

    const newest = await newestSale(api);
    expect([newest.from.id, newest.createdBy.id]).toEqual([elias.id, mila.id]);
    expect([await savedSpots(mila), await savedSpots(elias)]).toEqual(saved);
  });

  test('S9: a till without a working dock still sells', async ({ page }, testInfo) => {
    const { till, driver, api } = await openBar(page);
    const { cola } = till.products;
    const { mila } = till.buyers;
    await page.route('**/quick-buy?*', (route) => route.fulfill({ status: 500, json: {} }));

    await driver.openAs(till.pos.id, mila);
    await driver.expectDock();
    await driver.saveProof(`quick-buy-s9-failed-${testInfo.project.name}`);
    await driver.order(cola);
    await driver.checkoutButton().click();
    await expect(page.getByText(`Transaction complete: ${mila.name}, €1.10`)).toBeVisible({
      timeout: 10_000,
    });
    expect(await api.all()).toHaveLength(1);
  });

  test('S10: a staffed till has no dock', async ({ page }) => {
    await scenario.reset();
    const till = await scenario.arrangeQuickBuy({ staffed: true });
    const { alice } = till.cashiers;
    const { mila } = till.buyers;
    await scenario.arrangeQuickBuyPurchases(till, [
      { buyerId: mila.id, product: 'cola', count: 5 },
    ]);
    const driver = new CheckoutDriver(page);
    await driver.openAs(till.pos.id, alice);
    await driver.pickBuyer(mila);
    await expect(driver.dock()).toHaveCount(0);
    const grid = (await page.getByTestId('product-grid').boundingBox())!;
    const pane = (await page.locator('main').boundingBox())!;
    expect(pane.y + pane.height - (grid.y + grid.height)).toBeLessThanOrEqual(24);
    expect(driver.dockLoads()).toBe(0);
  });
});
