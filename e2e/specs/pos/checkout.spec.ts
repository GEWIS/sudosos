import { expect, test, type Browser, type Page } from '@playwright/test';
import { CheckoutDriver, SalesApi } from '../../drivers/checkout-driver';
import { decodeJwt } from '../../drivers/session-drivers';
import { scenario, type ArrangedCheckoutResult } from '../../fixtures/scenario';

const RECOVERY = { timeout: 25_000 };
const PUSHED = { timeout: 1_000 };
const SALES_ENDPOINT = '**/api/v1/transactions';
const RECORDED = '/sounds/sale-recorded.wav';
const FAILED = '/sounds/sale-failed.wav';

async function openTwoTills(page: Page, browser: Browser) {
  await scenario.reset();
  const till: ArrangedCheckoutResult = await scenario.arrangeCheckout();
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const first = new CheckoutDriver(page);
  const second = new CheckoutDriver(await context.newPage());
  await first.countSounds();
  await second.countSounds();
  await second.makeConnectionCuttable();
  await first.openAs(till.pos.id, till.cashiers.alice);
  await second.openAs(till.pos.id, till.cashiers.bob);
  await first.expectLiveWith(0);
  await second.expectLiveWith(0);
  return { till, first, second, api: new SalesApi(till), close: () => context.close() };
}

async function openTill(page: Page, options: Parameters<typeof scenario.arrangeCheckout>[0] = {}) {
  await scenario.reset();
  const till = await scenario.arrangeCheckout(options);
  const driver = new CheckoutDriver(page);
  await driver.countSounds();
  await driver.openAs(till.pos.id, till.cashiers.bob);
  await driver.expectLiveWith(0);
  return { till, driver, api: new SalesApi(till) };
}

async function openSelfServiceTill(
  page: Page,
  who: 'mila' | 'nora',
  options: Omit<Parameters<typeof scenario.arrangeCheckout>[0], 'selfService'> = {},
) {
  await scenario.reset();
  const till = await scenario.arrangeCheckout({ ...options, selfService: true });
  const driver = new CheckoutDriver(page);
  await driver.countSounds();
  await driver.openAs(till.pos.id, till.buyers[who]);
  await expect(page.getByTestId('order-total')).toContainText('€');
  return { till, driver, api: new SalesApi(till) };
}

async function openTillWithEarlierSales(page: Page) {
  await scenario.reset();
  const till = await scenario.arrangeCheckout({ earlierSales: true });
  const driver = new CheckoutDriver(page);
  await driver.openAs(till.pos.id, till.cashiers.bob);
  await expect(driver.sales().first()).toBeVisible();
  return { till, driver, api: new SalesApi(till) };
}

test.describe('pos/checkout', () => {
  test.describe.configure({ timeout: 90_000 });

  test('S1: a member buys products and the till locks behind them', async ({ page }, testInfo) => {
    const { till, driver, api } = await openSelfServiceTill(page, 'mila');
    const { cola } = till.products;
    const { mila } = till.buyers;
    await expect(driver.buyer()).toHaveText('Mila');
    await expect(page.getByRole('button', { name: 'Link card' })).toBeVisible();
    await expect(page.getByTestId('flight-layer')).toHaveCSS('pointer-events', 'none');

    await driver.order(cola, cola);
    await expect(page.getByTestId('order-total')).toContainText('€2.20');
    await expect(page.getByTestId('order-total')).toContainText('€7.80');

    await driver.checkoutButton().click();
    await expect(driver.checkoutButton()).toHaveText('Cancel (3)');
    await driver.saveProof(`checkout-s1-countdown-${testInfo.project.name}`);

    await expect(page.getByText(`Transaction complete: ${mila.name}, €2.20`)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText('New balance: €7.80')).toBeVisible();
    await driver.saveProof(`checkout-s1-recorded-${testInfo.project.name}`);
    await driver.expectLocked();

    expect(await driver.sounds()).toEqual([RECORDED]);
    const sales = await api.all();
    expect(
      sales.map(({ value, from, createdBy }) => [value.amount, from.id, createdBy.id]),
    ).toEqual([[220, mila.id, mila.id]]);
    expect(await api.balanceCents(mila)).toBe(780);
  });

  test('S2: stopping the countdown records nothing', async ({ page }) => {
    const { till, driver, api } = await openSelfServiceTill(page, 'mila');
    const { cola, appleJuice } = till.products;
    await driver.order(cola, cola);
    await driver.checkoutButton().click();
    await expect(driver.checkoutButton()).toHaveText('Cancel (2)');
    await driver.checkoutButton().click();

    await expect(driver.checkoutButton()).toHaveText('Checkout');
    await expect(driver.lines()).toHaveCount(1);
    await expect(driver.lines().getByTestId('line-count')).toHaveText('2');
    await driver.order(appleJuice);
    await expect(driver.lines()).toHaveCount(2);

    await page.waitForTimeout(5_000);
    expect(driver.sent()).toHaveLength(0);
    expect(await api.all()).toHaveLength(0);
  });

  test("S3: a cashier's tap records the sale at once, and only once", async ({ page }, testInfo) => {
    const { till, driver, api } = await openTill(page);
    const { cola, blond, weizen } = till.products;
    const { elias } = till.buyers;
    const { alice, bob } = till.cashiers;
    await driver.order(cola, blond, weizen);
    await driver.pickBuyer(elias);
    await driver.openCashierPicker();
    await expect(driver.cashier(alice.name)).toBeVisible();
    await driver.saveProof(`checkout-s3-cashier-picker-${testInfo.project.name}`);

    const name = await driver.cashier(alice.name).boundingBox();
    if (!name) throw new Error('Missing the box of the name');
    await page.mouse.dblclick(name.x + name.width / 2, name.y + name.height / 2);
    await expect(driver.sales()).toHaveCount(1, PUSHED);
    await expect(driver.sales()).toContainText(elias.name, PUSHED);
    await expect(driver.sales()).toContainText(`by ${alice.name}`);
    await driver.expectReadyForNextOrder();
    await expect(page.getByText(`Transaction complete: ${elias.name}, €5.35`)).toBeVisible();

    expect(driver.sent()).toHaveLength(1);
    const token = driver.sent()[0]!.authorization!.replace('Bearer ', '');
    expect(decodeJwt(token).user?.id).toBe(bob.id);
    const sales = await api.all();
    expect(
      sales.map(({ value, from, createdBy }) => [value.amount, from.id, createdBy.id]),
    ).toEqual([[535, elias.id, alice.id]]);
    expect(await api.balanceCents(elias)).toBe(2000 - 535);
  });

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

  test('S7: the cashier sees that a round was already entered', async ({ page }, testInfo) => {
    const { till, driver, api } = await openTillWithEarlierSales(page);
    const { robin, mila, tess, zoe } = till.buyers;
    const salesBefore = await api.all();
    for (let tap = 0; tap < 3; tap += 1) await driver.tile('Cola Zero').click();

    await driver.openPicker();
    const eliasDisplayName = 'Elias "Eli" de Wit';
    const newestFirst = [eliasDisplayName, robin.name, mila.name, tess.name, zoe.name];
    expect(newestFirst).not.toEqual([...newestFirst].sort());
    await expect(driver.buyerNames()).toHaveText(newestFirst);
    const first = driver.buyerRows().first();
    await expect(first).toContainText(eliasDisplayName);
    await expect(first).toContainText(/[23] min ago/);
    await expect(first).toContainText('3x Cola Zero');
    await expect(first).toContainText(`by ${till.cashiers.alice.name}`);
    await driver.saveProof(`checkout-s7-latest-buyers-${testInfo.project.name}`);

    await driver.picker().getByRole('button', { name: 'Back' }).click();
    await expect(driver.picker()).toHaveCount(0);
    await expect(driver.buyer()).toHaveText('No one');
    await expect(driver.lines()).toHaveCount(1);
    await expect(driver.lines().getByTestId('line-count')).toHaveText('3');
    expect(await api.all()).toEqual(salesBefore);
  });

  test('S8: the most likely buyer comes first, despite a typo', async ({ page }, testInfo) => {
    const { till, driver, api } = await openTillWithEarlierSales(page);
    const { zoe, zoeJanssens } = till.buyers;
    await driver.openPicker();
    await driver.searchBuyer('zoe jansn');
    await expect(driver.buyerNames()).toHaveText([zoe.name, zoeJanssens.name]);
    await expect(driver.buyerRows().first()).toContainText('yesterday');
    await driver.saveProof(`checkout-s8-typo-${testInfo.project.name}`);

    await api.record({
      cashier: till.cashiers.alice,
      buyer: zoeJanssens,
      products: [[till.products.blond, 2]],
    });
    await expect(driver.buyerRows().last()).toContainText('2x Blond', PUSHED);
    await expect(driver.buyerNames()).toHaveText([zoe.name, zoeJanssens.name]);
  });

  test("S9: the order panel goes from the till's sales, to the buyer's, to the order", async ({
    page,
  }) => {
    const { till, driver } = await openTillWithEarlierSales(page);
    const { elias, mila } = till.buyers;
    await expect(driver.sales().filter({ hasText: elias.name })).toHaveCount(1);
    await expect(driver.sales().filter({ hasText: mila.name })).toHaveCount(1);

    const expectOnlyHisSalesHere = async () => {
      await expect(driver.heading('Recent purchases')).toBeVisible();
      await expect(driver.sales()).toHaveCount(1);
      await expect(driver.sales()).toContainText('3x Cola Zero');
    };
    await driver.pickBuyer(elias, 'eli');
    await expectOnlyHisSalesHere();

    await driver.tile('Cola').click();
    await expect(driver.lines()).toHaveCount(1);
    await expect(driver.sales()).toHaveCount(0);

    await driver.removeLine(till.products.cola);
    await expect(driver.lines()).toHaveCount(0);
    await expectOnlyHisSalesHere();
  });

  test('S10: a lost answer does not charge anyone twice', async ({ page }, testInfo) => {
    const { till, driver, api } = await openTill(page);
    const { elias } = till.buyers;
    await driver.order(till.products.toastie, till.products.weizen);
    await driver.pickBuyer(elias);

    const savedAtTheFirstRequest: number[] = [];
    await page.route(
      SALES_ENDPOINT,
      async (route) => {
        savedAtTheFirstRequest.push((await route.fetch()).status());
        await route.abort();
      },
      { times: 1 },
    );
    await driver.chargeAs(till.cashiers.alice);
    await expect(page.getByText('Checking whether the transaction was completed')).toBeVisible();
    expect(savedAtTheFirstRequest).toEqual([201]);
    expect(await driver.sounds()).toEqual([]);
    await expect(driver.lines()).toHaveCount(2);
    await expect(driver.checkoutButton()).toBeDisabled();
    await driver.saveProof(`checkout-s10-checking-${testInfo.project.name}`);

    await expect(page.getByText(`Transaction complete: ${elias.name}, €5.00`)).toBeVisible();
    await driver.expectReadyForNextOrder();
    await expect(driver.sales()).toHaveCount(1);
    expect(await driver.sounds()).toEqual([RECORDED]);

    expect(driver.sent()).toHaveLength(2);
    expect(new Set(driver.sent().map(({ key }) => key)).size).toBe(1);
    const sales = await api.all();
    expect(sales.map(({ value, from }) => [value.amount, from.id])).toEqual([[500, elias.id]]);
    expect(await api.balanceCents(elias)).toBe(2000 - 500);
  });

  test('a check goes on with the same sale after someone else signs in', async ({ page }) => {
    const { till, driver, api } = await openTill(page);
    const { elias } = till.buyers;
    const { alice, bob } = till.cashiers;
    await driver.order(till.products.cola);
    await driver.pickBuyer(elias);
    let requests = 0;
    await page.route(SALES_ENDPOINT, async (route) => {
      requests += 1;
      if (requests === 1) {
        await route.fetch();
        await route.abort();
      } else if (requests === 2) {
        const headers = { ...route.request().headers(), authorization: 'Bearer expired' };
        await route.continue({ headers });
      } else {
        await route.continue();
      }
    });
    await driver.chargeAs(bob);
    await driver.expectLocked();
    await driver.unlockAs(alice);
    await expect(page.getByText('Checking whether the transaction was completed')).toBeVisible();
    await expect(page.getByText(`Transaction complete: ${elias.name}, €1.10`)).toBeVisible();

    const signedInAs = driver
      .sent()
      .map(({ authorization }) => decodeJwt(authorization!.replace('Bearer ', '')).user?.id);
    expect(signedInAs).toEqual([bob.id, bob.id, alice.id]);
    expect(new Set(driver.sent().map(({ key }) => key)).size).toBe(1);
    expect((await api.all()).map(({ createdBy }) => createdBy.id)).toEqual([bob.id]);
    expect(await api.balanceCents(elias)).toBe(2000 - 110);
  });

  test('S11: a cashier sees that a buyer is under 18 and can still sell alcohol', async ({ page }) => {
    const { till, driver, api } = await openTill(page);
    const { robin, elias } = till.buyers;
    await driver.order(till.products.blond);
    const lineBefore = await driver.lines().first().boundingBox();
    const mark = page.getByLabel('Under 18');

    await driver.openPicker();
    await driver.searchBuyer(String(elias.memberNumber));
    const eliasRow = driver.buyerRows().filter({ hasText: String(elias.memberNumber) });
    await expect(eliasRow).toBeVisible();
    await expect(eliasRow.getByLabel('Under 18')).toHaveCount(0);
    await driver.picker().getByRole('textbox').fill('');
    await driver.searchBuyer(String(robin.memberNumber));
    const row = driver.buyerRows().filter({ hasText: robin.name });
    await expect(row.getByLabel('Under 18')).toHaveText('-18');
    await row.click();
    await expect(driver.buyer()).toContainText(robin.name);
    await expect(mark).toHaveCount(1);
    expect(await driver.lines().first().boundingBox()).toEqual(lineBefore);

    await driver.chargeAs(till.cashiers.alice);
    await driver.expectReadyForNextOrder();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(driver.sales().first()).toContainText('1x Blond');
    const sales = await api.all();
    expect(sales.map(({ value, from }) => [value.amount, from.id])).toEqual([[225, robin.id]]);
  });

  test('S12: someone who may not go into debt cannot spend more than they have', async ({
    page,
    browser,
  }, testInfo) => {
    const { till, first, second, api, close } = await openTwoTills(page, browser);
    const { cola, blond, toastie } = till.products;
    const { nora } = till.buyers;
    await first.order(cola, blond, blond);
    await first.pickBuyer(nora);
    await expect(page.getByTestId('order-total')).toContainText('€0.40');

    await second.order(toastie);
    await second.pickBuyer(nora);
    await second.chargeAs(till.cashiers.bob);
    await second.expectReadyForNextOrder();

    const answer = page.waitForResponse(SALES_ENDPOINT);
    await first.chargeAs(till.cashiers.alice);
    const refused = await answer;
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
    await expect(page.getByRole('alert')).toHaveText(`${nora.name} does not have enough balance.`);
    await expect(first.lines()).toHaveCount(2);
    await expect(first.buyer()).toHaveText(nora.name);
    await expect(page.getByTestId('order-total')).toContainText('€2.60 is missing');
    await expect(first.checkoutButton()).toBeDisabled();
    await first.saveProof(`checkout-s12-refused-${testInfo.project.name}`);

    expect((await api.all()).map(({ value }) => value.amount)).toEqual([300]);
    expect(await api.balanceCents(nora)).toBe(300);
    await close();
  });

  test('S13: a member charges someone else without seeing what they bought', async ({
    page,
  }, testInfo) => {
    await scenario.reset();
    const till = await scenario.arrangeCheckout({ selfService: true, lowBalance: true });
    const api = new SalesApi(till);
    const { cola, bitterballen } = till.products;
    const { mila, nora } = till.buyers;
    await api.recordOnSelfService({ cashier: mila, buyer: nora, products: [[cola, 1]] });

    const recentlyChargedStatuses: number[] = [];
    const noraBalanceRequests: string[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/api/v1/users/recently-charged')) {
        recentlyChargedStatuses.push(response.status());
      }
    });
    page.on('request', (request) => {
      if (request.url().includes(`/api/v1/balances/${nora.id}`)) {
        noraBalanceRequests.push(request.url());
      }
    });

    const driver = new CheckoutDriver(page);
    await driver.countSounds();
    await driver.openAs(till.pos.id, mila);
    await expect(driver.buyer()).toHaveText('Mila');
    await expect(page.getByRole('button', { name: 'Link card' })).toBeVisible();

    await driver.openPicker();
    await expect(page.getByText('Recently charged')).toBeVisible();
    await expect(driver.buyerRows()).toHaveCount(1);
    const noraRow = driver.buyerRows().first();
    await expect(noraRow).toContainText(nora.name);
    await expect(noraRow).not.toContainText('Cola');
    await expect(noraRow).not.toContainText('by');
    await expect(driver.picker().getByRole('button', { name: 'Charge yourself' })).toHaveCount(0);
    await driver.saveProof(`checkout-s13-picker-${testInfo.project.name}`);

    await noraRow.click();
    await expect(driver.picker()).toHaveCount(0);
    await expect(driver.buyer()).toContainText(nora.name);
    await expect(page.getByRole('button', { name: 'Link card' })).toHaveCount(0);
    await expect(driver.sales()).toHaveCount(0);
    await expect(page.getByText('Recent purchases')).toHaveCount(0);
    await expect(page.getByTestId('order-total')).not.toContainText('Balance');
    await expect(page.getByTestId('order-total')).not.toContainText('After purchase');
    await expect(page.getByTestId('order-total')).not.toContainText('€1.50');
    await expect(driver.tile(bitterballen.name)).toHaveAttribute('aria-disabled', 'false');

    await driver.openPicker();
    await expect(driver.picker().getByRole('button', { name: 'Charge yourself' })).toBeVisible();
    await driver.picker().getByRole('button', { name: 'Charge yourself' }).click();
    await expect(driver.buyer()).toHaveText('Mila');
    await expect(page.getByRole('button', { name: 'Link card' })).toBeVisible();

    await driver.openPicker();
    await driver.searchBuyer('nora');
    await expect(driver.buyerRows().first()).toContainText(nora.name);
    await expect(driver.buyerRows().first()).not.toContainText('Cola');
    await driver.buyerRows().first().click();
    await expect(driver.buyer()).toContainText(nora.name);

    await driver.order(cola);
    await expect(page.getByTestId('order-total')).toContainText('€1.10');
    await expect(page.getByTestId('order-total')).not.toContainText('After purchase');
    await driver.saveProof(`checkout-s13-other-${testInfo.project.name}`);

    await driver.checkoutButton().click();
    await expect(driver.checkoutButton()).toHaveText('Cancel (3)');
    await expect(page.getByText(`Transaction complete: ${nora.name}, €1.10`)).toBeVisible({
      timeout: 8_000,
    });
    await expect(page.getByText('New balance')).toHaveCount(0);
    await driver.expectLocked();

    expect(recentlyChargedStatuses).toContain(200);
    expect(noraBalanceRequests).toEqual([]);
    expect(await driver.sounds()).toEqual([RECORDED]);
    const recorded = (await api.all()).filter(
      ({ from, createdBy }) => from.id === nora.id && createdBy.id === mila.id,
    );
    expect(recorded).toHaveLength(2);
    expect(await api.balanceCents(nora)).toBe(40);
  });

  test('S14: a guest pays by card after a declined attempt', async ({
    page,
    browser,
  }, testInfo) => {
    const { till, first, second, api, close } = await openTwoTills(page, browser);
    const { bitterballen, toastie, appleJuice } = till.products;
    const { userId: posUserId, balanceCents: initialPosBalance } = await api.posAccount();

    await first.order(bitterballen, toastie, toastie, appleJuice, appleJuice);
    await expect(page.getByTestId('order-total')).toContainText('\u20ac13.35');
    await expect(first.payByCardButton()).toBeVisible();

    await first.startCardPaymentAs(till.cashiers.alice);
    await expect(first.cardPaymentView()).toBeVisible();
    await expect(first.cardPaymentView()).toContainText('Bar reader');
    await expect(first.cardPaymentView()).toContainText('Waiting for card');
    await expect(first.cardPaymentView()).toContainText('\u20ac13.35');
    await first.saveProof(`checkout-s14-waiting-${testInfo.project.name}`);

    const stripeId = first.lastTerminalPaymentIntentId();
    await first.deliverTerminalWebhook(stripeId, 'declined');

    await expect(first.cardPaymentView()).toContainText('Card payment declined');
    await expect(first.cardPaymentView().getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(first.cardPaymentView().getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(first.lines()).toHaveCount(3);
    await expect(page.getByTestId('order-total')).toContainText('\u20ac13.35');
    await first.saveProof(`checkout-s14-declined-${testInfo.project.name}`);

    const restarted = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        /\/api\/v1\/terminal-payments\/\d+\/start$/.test(response.url()),
    );
    await first.cardPaymentView().getByRole('button', { name: 'Try again' }).click();
    expect((await restarted).status()).toBe(204);
    await expect(first.cardPaymentView()).toContainText('Waiting for card');

    await first.tapProductOnceCardPaymentCloses('Cola');
    await first.deliverTerminalWebhook(stripeId, 'succeeded');
    await expect(page.getByText('Card payment received: \u20ac13.35')).toBeVisible();
    await expect(first.cardPaymentView()).toHaveCount(0);
    await expect(page.locator('body')).toHaveAttribute('data-late-tap', 'sent');
    await expect(first.lines()).toHaveCount(0);
    await expect(first.sales()).toHaveCount(1);
    await first.saveProof(`checkout-s14-paid-${testInfo.project.name}`);

    for (const driver of [first, second]) {
      await expect(driver.sales()).toHaveCount(1);
      const sale = driver.sales().first();
      await expect(sale).toContainText('Card payment');
      await expect(sale).toContainText('\u20ac13.35');
    }

    const sales = await api.all();
    expect(
      sales.map(({ value, from, createdBy }) => [value.amount, from.id, createdBy.id]),
    ).toEqual([[1335, posUserId, till.cashiers.alice.id]]);
    expect((await api.posAccount()).balanceCents).toBe(initialPosBalance);
    await close();
  });

  test('cancelling a declined card payment keeps the order intact', async ({ page }) => {
    const { till, driver, api } = await openTill(page);
    const { cola, blond } = till.products;
    await driver.order(cola, blond);
    await expect(page.getByTestId('order-total')).toContainText('\u20ac3.35');
    await expect(driver.payByCardButton()).toBeVisible();

    const paymentId = await driver.startCardPaymentAs(till.cashiers.alice);
    await expect(driver.cardPaymentView()).toContainText('Waiting for card');

    const stripeId = driver.lastTerminalPaymentIntentId();
    await driver.deliverTerminalWebhook(stripeId, 'declined');
    await expect(driver.cardPaymentView()).toContainText('Card payment declined');

    const cancelled = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/api/v1/terminal-payments/${paymentId}/cancel`),
    );
    await driver.cardPaymentView().getByRole('button', { name: 'Cancel' }).click();
    expect((await cancelled).status()).toBe(200);

    await expect(driver.cardPaymentView()).toHaveCount(0);
    await expect(driver.lines()).toHaveCount(2);
    await expect(page.getByTestId('order-total')).toContainText('\u20ac3.35');
    expect(await api.terminalPaymentState(paymentId)).toBe('cancelled');
    expect(await api.all()).toHaveLength(0);
  });

  test('S15: a sale can be heard', async ({ page, browser }) => {
    const { till, first, second, api, close } = await openTwoTills(page, browser);
    const { bitterballen, cola } = till.products;
    const { elias, nora } = till.buyers;
    let release!: () => void;
    await page.route(
      SALES_ENDPOINT,
      async (route) => {
        await new Promise<void>((resolve) => (release = resolve));
        await route.continue();
      },
      { times: 1 },
    );
    await first.order(cola);
    await first.pickBuyer(elias);
    await first.chargeAs(till.cashiers.alice);
    await expect(page.getByText('Completing transaction')).toBeVisible();
    expect(await first.sounds()).toEqual([]);
    release();
    await first.expectReadyForNextOrder();
    expect(await first.sounds()).toEqual([RECORDED]);
    await expect(second.sales()).toHaveCount(1);

    await page.route(`**/api/v1/balances/${nora.id}`, (route) => route.abort());
    await first.order(bitterballen, bitterballen);
    await first.pickBuyer(nora);
    await expect(page.getByText('Balance unknown')).toBeVisible();
    await first.chargeAs(till.cashiers.alice);
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await first.sounds()).toEqual([RECORDED, FAILED]);
    expect(await second.sounds()).toEqual([]);
    expect(await api.all()).toHaveLength(1);
    await close();
  });

  test.describe('S16: someone who may not go into debt cannot add what they cannot pay', () => {
    test('a member on a self-service till cannot add more than they have left', async ({
      page,
    }) => {
      const { till, driver, api } = await openSelfServiceTill(page, 'nora', { lowBalance: true });
      const { cola, appleJuice } = till.products;
      await driver.order(cola, cola);
      await expect(page.getByTestId('order-total')).toContainText('€2.20');
      await expect(driver.tile('Cola')).toHaveAttribute('aria-disabled', 'true');
      await expect(driver.tile('Apple Juice')).toHaveAttribute('aria-disabled', 'true');

      const box = await driver.tile(appleJuice.name).boundingBox();
      if (!box) throw new Error('Missing Apple Juice tile');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.getByText('€0.40 left, Apple Juice costs €1.55')).toBeVisible();
      await expect(driver.lines()).toHaveCount(1);
      await expect(driver.lines().getByTestId('line-count')).toHaveText('2');

      await driver.removeLine(cola);
      await expect(driver.tile('Cola')).toHaveAttribute('aria-disabled', 'false');
      await expect(driver.tile('Apple Juice')).toHaveAttribute('aria-disabled', 'true');
      await driver.order(cola);
      await expect(driver.lines().getByTestId('line-count')).toHaveText('2');

      expect(driver.sent()).toHaveLength(0);
      expect(await api.all()).toHaveLength(0);
    });

    test('a cashier enters the order before picking them', async ({ page }) => {
      const { till, driver, api } = await openTill(page, { lowBalance: true });
      const { cola } = till.products;
      await driver.order(cola, cola, cola, cola);
      await driver.pickBuyer(till.buyers.nora);
      await expect(page.getByTestId('order-total')).toContainText('€1.80 is missing');
      await expect(driver.lines().getByTestId('line-count')).toHaveText('4');
      await expect(driver.tile('Cola')).toHaveAttribute('aria-disabled', 'true');
      await expect(driver.checkoutButton()).toBeDisabled();

      await driver.removeLine(cola);
      await expect(driver.checkoutButton()).toBeDisabled();
      await driver.removeLine(cola);
      await expect(driver.checkoutButton()).toBeEnabled();
      await expect(page.getByTestId('order-total')).toContainText('€0.40');
      expect(driver.sent()).toHaveLength(0);
      expect(await api.all()).toHaveLength(0);
    });
  });

  test.describe('S17: a till opens on the drinks that may be served now', () => {
    const openLargeTill = async (page: Page, says: string | null, selfService = true) => {
      await scenario.reset();
      const till = await scenario.arrangeCheckout({ selfService, drinks: true });
      const driver = new CheckoutDriver(page);
      if (says !== null) await driver.infoschermSays(says);
      await driver.openAs(till.pos.id, selfService ? till.buyers.mila : till.cashiers.bob);
      return { till, driver };
    };

    test('a self-service till opens on non-alcoholic drinks before alcohol time', async ({
      page,
    }, testInfo) => {
      const { driver } = await openLargeTill(page, '23:59');
      await expect(driver.category('Non-alcoholic')).toHaveAttribute('aria-pressed', 'true');
      await expect(driver.tile('Non-alcoholic drink 1')).toBeVisible();
      await expect(driver.tile('Alcoholic drink 1')).toHaveCount(0);
      await driver.saveProof(`checkout-s17-before-alcohol-time-${testInfo.project.name}`);

      const diagnostics = await driver.openDiagnostics();
      const row = diagnostics.getByTestId('diagnostics-alcohol-time');
      await expect(row).toContainText('23:59');
      await expect(row).toContainText(/Infoscherm answered 200 at \d\d:\d\d: "23:59"/);
    });

    test('a self-service till opens on alcoholic drinks from alcohol time', async ({ page }) => {
      const { driver } = await openLargeTill(page, '0:00');
      await expect(driver.category('Alcoholic')).toHaveAttribute('aria-pressed', 'true');
      await expect(driver.tile('Alcoholic drink 1')).toBeVisible();
    });

    test('a staffed till opens on alcoholic drinks before alcohol time', async ({ page }) => {
      const { driver } = await openLargeTill(page, '23:59', false);
      await expect(driver.category('Alcoholic')).toHaveAttribute('aria-pressed', 'true');
      await expect(driver.tile('Alcoholic drink 1')).toBeVisible();
    });

    test('Developer options says that infoscherm did not answer', async ({ page }) => {
      const { driver } = await openLargeTill(page, null, false);
      const diagnostics = await driver.openDiagnostics();
      const row = diagnostics.getByTestId('diagnostics-alcohol-time');
      await expect(row).toContainText('16:30');
      await expect(row).toContainText('Default');
      await expect(row).toContainText('No answer from infoscherm');
    });
  });

  test.describe('the buyer picker under real keys and taps', () => {
    test('one Enter picks the first result and leaves the picker closed', async ({ page }) => {
      const { till, driver } = await openTillWithEarlierSales(page);
      await driver.openPicker();
      await driver.searchBuyer('robin');
      await page.keyboard.press('Enter');
      await expect(driver.buyer()).toContainText(till.buyers.robin.name);
      await expect(driver.picker()).toHaveCount(0);
    });

    test('holding Enter picks once and does not open the picker again', async ({ page }) => {
      const { till, driver } = await openTillWithEarlierSales(page);
      await driver.openPicker();
      await driver.searchBuyer('robin');
      for (let repeat = 0; repeat < 6; repeat += 1) {
        await page.keyboard.down('Enter');
        await expect(driver.picker()).toHaveCount(0);
      }
      await page.keyboard.up('Enter');
      await expect(driver.picker()).toHaveCount(0);
      await expect(driver.buyer()).toContainText(till.buyers.robin.name);
    });

    test('holding Enter on a row picks once and does not open the picker again', async ({ page }) => {
      const { till, driver } = await openTillWithEarlierSales(page);
      await driver.openPicker();
      await driver.buyerRows().nth(1).focus();
      for (let repeat = 0; repeat < 4; repeat += 1) {
        await page.keyboard.down('Enter');
        await expect(driver.picker()).toHaveCount(0);
      }
      await page.keyboard.up('Enter');
      await expect(driver.buyer()).toContainText(till.buyers.robin.name);
    });

    test('Enter in an empty search field picks nobody', async ({ page }) => {
      const { driver } = await openTillWithEarlierSales(page);
      await driver.openPicker();
      await expect(driver.buyerRows()).toHaveCount(5);
      await page.keyboard.press('Enter');
      await expect(driver.picker().getByRole('textbox')).toBeVisible();
      await expect(driver.buyer()).toHaveText('No one');
    });

    test('a slow card reader sends nothing of the card code', async ({ page }) => {
      const { driver } = await openTillWithEarlierSales(page);
      const addresses: string[] = [];
      page.on('request', (request) => addresses.push(request.url()));
      await driver.openPicker();
      await page.keyboard.type('eli');
      await page.keyboard.type('nfc04a1b2c3', { delay: 200 });
      await page.keyboard.press('Enter');
      await expect(driver.picker().getByTestId('buyer-results')).toHaveAttribute('aria-busy', 'false');
      expect(addresses.some((address) => address.includes('search=eli'))).toBe(true);
      expect(addresses.filter((address) => /nfc|04a/i.test(address))).toEqual([]);
      await expect(driver.buyer()).toHaveText('No one');
    });

    for (const way of ['mouse', 'touch'] as const) {
      test(`a double ${way} tap on a row picks the buyer and adds no product`, async ({ page }) => {
        const { till, driver } = await openTillWithEarlierSales(page);
        const tile = await driver.tile('Blond').boundingBox();
        await driver.openPicker();
        const row = await driver.buyerRows().nth(1).boundingBox();
        if (!tile || !row) throw new Error('Missing the box of the tile or the row');
        const [x, y] = [tile.x + tile.width / 2, row.y + row.height / 2];
        expect(y).toBeGreaterThan(tile.y);
        expect(y).toBeLessThan(tile.y + tile.height);
        if (way === 'mouse') {
          await page.mouse.dblclick(x, y);
        } else {
          await page.touchscreen.tap(x, y);
          await page.touchscreen.tap(x, y);
        }
        await expect(driver.buyer()).toContainText(till.buyers.robin.name);
        await expect(driver.picker()).toHaveCount(0);
        await expect(driver.lines()).toHaveCount(0);

        for (let tap = 0; tap < 3; tap += 1) await driver.tile('Cola').click();
        await expect(driver.lines().getByTestId('line-count')).toHaveText('3');
      });
    }

    test('ten fast taps under the picked row lose at most the first one', async ({ page }) => {
      const { driver } = await openTillWithEarlierSales(page);
      const tile = await driver.tile('Blond').boundingBox();
      await driver.openPicker();
      const row = await driver.buyerRows().nth(1).boundingBox();
      if (!tile || !row) throw new Error('Missing the box of the tile or the row');
      const [x, y] = [tile.x + tile.width / 2, row.y + row.height / 2];
      for (let tap = 0; tap < 11; tap += 1) await page.mouse.click(x, y);
      await expect(driver.lines().getByTestId('line-count')).toHaveText(/^(9|10)$/);
    });
  });
});
