import { expect, test, type Locator } from '@playwright/test';
import { CheckoutDriver } from '../../drivers/checkout-driver';
import { UnlockDriver, type Box } from '../../drivers/operator-unlock-driver';
import { scenario, type ArrangedCheckoutResult, type CheckoutProduct } from '../../fixtures/scenario';

const TOLERANCE = 8;
const COLUMNS = [485, 592, 699];
const ROWS = [252, 359, 466, 573];
const KEY_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'E', '0', 'back'] as const;

const EXPECTED_KEYS = KEY_ORDER.map((key, index) => ({
  key,
  x: COLUMNS[index % 3]!,
  y: ROWS[Math.floor(index / 3)]!,
  width: 95,
  height: 95,
}));

const CARD_BOX: Box = { x: 28, y: 24, width: 1224, height: 976 };
const RAIL_BOX: Box = { x: 859, y: 25, width: 392, height: 974 };
const SETTINGS_BOX: Box = { x: 791, y: 51, width: 44, height: 44 };
const SEARCH_BOX: Box = { x: 55, y: 51, width: 214, height: 48 };
const LOCK_BOX: Box = { x: 882, y: 49, width: 50, height: 50 };
const STAFFED_BUYER_BOX: Box = { x: 942, y: 49, width: 287, height: 50 };
const STAFFED_CHECKOUT_BOX: Box = { x: 882, y: 907, width: 347, height: 68 };
const STAFFED_CHARGE_BOX: Box = { x: 882, y: 907, width: 265, height: 68 };
const CARD_PAYMENT_BOX: Box = { x: 1157, y: 907, width: 72, height: 68 };
const SELF_CHECKOUT_BOX: Box = { x: 882, y: 907, width: 265, height: 68 };
const SIGN_OUT_BOX: Box = { x: 1157, y: 907, width: 72, height: 68 };
const TILE_COLUMNS = [55, 213, 370, 528, 685];
const DOCK_BOX: Box = { x: 45, y: 895, width: 794, height: 104 };
const DOCK_SPOT_BOX: Box = { x: 55, y: 907, width: 121, height: 80 };
const DOCK_SPOT_STEP = 131;

function expectClose(actual: number, expected: number, label: string) {
  expect(Math.abs(actual - expected), `${label}: got ${actual}, expected ${expected}`).toBeLessThanOrEqual(
    TOLERANCE,
  );
}

function expectBox(box: Box, expected: Box, label: string) {
  expectClose(box.x, expected.x, `${label}.x`);
  expectClose(box.y, expected.y, `${label}.y`);
  expectClose(box.width, expected.width, `${label}.width`);
  expectClose(box.height, expected.height, `${label}.height`);
}

async function boxOf(locator: Locator, label: string): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Missing bounding box for ${label}`);
  return box;
}

function expectKeysMatchContract(actual: Array<Box & { key: string }>) {
  expect(actual).toHaveLength(EXPECTED_KEYS.length);
  for (let i = 0; i < EXPECTED_KEYS.length; i += 1) {
    expectBox(actual[i]!, EXPECTED_KEYS[i]!, `key-${EXPECTED_KEYS[i]!.key}`);
  }
}

test.describe('pos/layout contract (1280 x 1024)', () => {
  test.describe.configure({ timeout: 90_000 });

  let selfServicePosId = 0;
  let staffedPosId = 0;
  let bannerPrefix = '';
  let bar: ArrangedCheckoutResult;
  let borrel: ArrangedCheckoutResult;

  test.beforeAll(async () => {
    await scenario.reset();
    const { organ } = await scenario.arrangeCatalogOrgan({ name: 'Layout Borrelcommissie' });
    const selfService = await scenario.arrangePos({
      name: 'Layout Bar',
      organName: organ.firstName,
      useAuthentication: true,
    });
    const staffed = await scenario.arrangePos({
      name: 'Layout Borrel',
      organName: organ.firstName,
      useAuthentication: false,
    });
    selfServicePosId = selfService.pos.id;
    staffedPosId = staffed.pos.id;

    const email = 'layout-anna@sudosos.test';
    await scenario.arrangeUser({
      email,
      firstName: 'Anna',
      lastName: 'Member',
      type: 'MEMBER',
      pin: '2468',
    });
    await scenario.profileMember({ email, memberId: 12345 });
    await scenario.arrangeOrganMember({ email, organName: organ.firstName });

    bar = await scenario.arrangeCheckout({ selfService: true });
    borrel = await scenario.arrangeCheckout();

    bannerPrefix = 'Layout Banner ';
    await scenario.arrangePosBanners({ prefix: bannerPrefix });
  });

  test.afterAll(async () => {
    if (bannerPrefix) await scenario.cleanupBanners(bannerPrefix);
  });

  for (const language of ['en', 'nl'] as const) {
    const labels =
      language === 'en'
        ? {
            signOut: 'Sign out',
            settings: 'Settings',
            linkCard: 'Link card',
            payByCard: 'Pay by card',
          }
        : {
            signOut: 'Uitloggen',
            settings: 'Instellingen',
            linkCard: 'Kaart koppelen',
            payByCard: 'Betalen met pin',
          };

    const words =
      language === 'en'
        ? { searchLabel: 'Product name', categories: 'Categories', all: 'All', total: 'Total' }
        : { searchLabel: 'Productnaam', categories: 'Categorieën', all: 'Alle', total: 'Totaal' };

    test(`locked keypad, banner strip, and self-service signed-in controls keep their boxes (${language})`, async ({
      page,
    }) => {
      const { token } = await scenario.arrangeTillToken({ posId: selfServicePosId });
      const driver = new UnlockDriver(page);
      await driver.setLanguage(language);
      await driver.holdToken(token);

      await driver.open();
      await driver.expectLocked('Layout Bar');

      expectKeysMatchContract(await driver.keyBoxes());

      const bannerBox = await driver.bannerStrip().boundingBox();
      if (!bannerBox) throw new Error('Missing bounding box for banner strip');
      expectBox(bannerBox, { x: 20, y: 849, width: 1240, height: 155 }, 'banner-strip');

      let releaseCheck!: () => void;
      await page.route('**/api/v1/authentication/member/pin', async (route) => {
        await new Promise<void>((resolve) => {
          releaseCheck = resolve;
        });
        await route.continue();
      });

      const wrongAttempt = driver.tap('123459999');
      await expect(driver.key('1')).toHaveAttribute('aria-disabled', 'true');
      expectKeysMatchContract(await driver.keyBoxes());
      releaseCheck();
      await wrongAttempt;
      await page.unroute('**/api/v1/authentication/member/pin');

      await expect(driver.key('1')).toHaveAttribute('aria-disabled', 'false');
      expectKeysMatchContract(await driver.keyBoxes());

      await driver.tap('2468');
      await expect(page.getByRole('button', { name: labels.signOut })).toBeVisible();

      expectBox(await boxOf(page.locator('main'), 'card'), CARD_BOX, 'card');
      expectBox(await boxOf(page.locator('aside'), 'rail'), RAIL_BOX, 'rail');
      expectBox(
        await boxOf(page.getByRole('button', { name: labels.signOut }), 'sign-out'),
        SIGN_OUT_BOX,
        'sign-out',
      );
      expectBox(
        await boxOf(page.getByRole('button', { name: labels.settings }), 'settings'),
        SETTINGS_BOX,
        'settings',
      );

      const linkCardBox = await boxOf(
        page.getByRole('button', { name: labels.linkCard }),
        'link-card',
      );
      expectClose(linkCardBox.x, 882, 'link-card.x');
      expectClose(linkCardBox.y, 49, 'link-card.y');
      expectClose(linkCardBox.height, 50, 'link-card.height');
      expect(linkCardBox.width, 'link-card.width').toBeGreaterThanOrEqual(44);

      await expect(page.getByTestId('buyer')).toHaveText('Anna');
      const buyerBox = await boxOf(page.getByTestId('buyer'), 'self-buyer');
      expectClose(buyerBox.x, linkCardBox.x + linkCardBox.width + 10, 'self-buyer.x');
      expectClose(buyerBox.x + buyerBox.width, 1229, 'self-buyer.right');
      expectClose(buyerBox.y, 49, 'self-buyer.y');
      expectClose(buyerBox.height, 50, 'self-buyer.height');
    });

    test(`staffed till locked keypad and open Settings button keep their boxes (${language})`, async ({
      page,
    }) => {
      const { token } = await scenario.arrangeTillToken({ posId: staffedPosId });
      const driver = new UnlockDriver(page);
      await driver.setLanguage(language);
      await driver.holdToken(token);

      await driver.open();
      await driver.expectLocked('Layout Borrel');
      expectKeysMatchContract(await driver.keyBoxes());

      await driver.tap('123452468');
      await expect(page.getByRole('button', { name: labels.settings })).toBeVisible();
      await expect(page.getByRole('button', { name: labels.signOut })).toHaveCount(0);
      await expect(page.getByRole('button', { name: labels.linkCard })).toHaveCount(0);

      expectBox(await boxOf(page.locator('main'), 'staffed-card'), CARD_BOX, 'staffed-card');
      expectBox(
        await boxOf(page.getByRole('button', { name: labels.settings }), 'staffed-settings'),
        SETTINGS_BOX,
        'staffed-settings',
      );
    });

    test(`the buyer picker and the order header keep their boxes (${language})`, async ({ page }) => {
      const checkout = new CheckoutDriver(page);
      await checkout.setLanguage(language);
      await checkout.openAs(borrel.pos.id, borrel.cashiers.alice);
      await checkout.tile('Cola').click();

      const { back, clear, lock } =
        language === 'en'
          ? {
              back: 'Back',
              clear: 'Clear buyer',
              lock: 'Keep this buyer after the sale',
            }
          : { back: 'Terug', clear: 'Koper wissen', lock: 'Houd deze koper na de verkoop' };

      const expectHeader = async (label: string, hasBuyer: boolean) => {
        const buyer = await boxOf(checkout.buyer(), label);
        if (hasBuyer) {
          expectBox(buyer, STAFFED_BUYER_BOX, label);
        } else {
          expectClose(buyer.x + buyer.width, 1229, `${label}.right`);
          expectClose(buyer.y, 49, `${label}.y`);
          expectClose(buyer.height, 50, `${label}.height`);
          expect(buyer.x, `${label}.x`).toBeGreaterThanOrEqual(942);
        }
        const line = await boxOf(checkout.lines().first(), 'line');
        expectBox(line, { x: 882, y: 122, width: 347, height: 68 }, `${label}: line`);
      };
      const expectLock = async (label: string) =>
        expectBox(await boxOf(page.getByRole('button', { name: lock }), label), LOCK_BOX, label);

      await expectHeader('no buyer', false);
      await checkout.openPicker();
      const picker = checkout.picker();
      const measurePickerControls = async () => {
        const backBox = await boxOf(picker.getByRole('button', { name: back }), 'back');
        expectClose(backBox.x, 55, 'back.x');
        expectClose(backBox.y, 51, 'back.y');
        expectClose(backBox.height, 48, 'back.height');
        expect(backBox.width, 'back.width').toBeGreaterThanOrEqual(44);

        const searchBox = await boxOf(picker.getByRole('textbox'), 'search');
        expectBox(
          searchBox,
          { x: backBox.x + backBox.width + 12, y: 51, width: 280, height: 48 },
          'search',
        );

        const clearBox = await boxOf(picker.getByRole('button', { name: clear }), 'clear');
        expectClose(clearBox.x, searchBox.x + searchBox.width + 12, 'clear.x');
        expectClose(clearBox.y, 51, 'clear.y');
        expectClose(clearBox.height, 48, 'clear.height');
        expect(clearBox.width, 'clear.width').toBeGreaterThanOrEqual(44);
        expect(clearBox.x + clearBox.width, 'clear.right').toBeLessThanOrEqual(SETTINGS_BOX.x - 12);

        return { backBox, searchBox, clearBox };
      };
      const controlsBefore = await measurePickerControls();
      await checkout.searchBuyer('zoe');
      await expect(checkout.buyerRows()).toHaveCount(4);
      const controlsAfter = await measurePickerControls();
      expectBox(controlsAfter.backBox, controlsBefore.backBox, 'back-stable');
      expectBox(controlsAfter.searchBox, controlsBefore.searchBox, 'search-stable');
      expectBox(controlsAfter.clearBox, controlsBefore.clearBox, 'clear-stable');

      let firstRowHeight: number | null = null;
      for (const [index, row] of (await checkout.buyerRows().all()).entries()) {
        const rowBox = await boxOf(row, `row-${index}`);
        expectBox(rowBox, { x: 55, y: 141 + 82 * index, width: 774, height: 72 }, `row-${index}`);
        firstRowHeight ??= rowBox.height;
        expectClose(rowBox.height, firstRowHeight, `row-${index}-consistent-height`);
      }
      await picker.getByRole('button', { name: back }).click();

      const { elias, robin, wilhelmina } = borrel.buyers;
      expect(wilhelmina.name).toHaveLength(40);
      for (const person of [elias, robin, wilhelmina]) {
        await checkout.pickBuyer(person);
        await expectHeader(person.name, true);
        await expectLock(`lock for ${person.name}`);
        expectBox(
          await boxOf(checkout.checkoutButton(), 'checkout'),
          STAFFED_CHECKOUT_BOX,
          'checkout',
        );
        await expect(page.getByRole('button', { name: labels.payByCard })).toHaveCount(0);
      }
      await page.getByRole('button', { name: lock }).click();
      await expect(page.getByRole('button', { name: lock })).toHaveAttribute('aria-pressed', 'true');
      await expectHeader('locked', true);
      await expectLock('locked');
    });

    test(`the quick-buy dock keeps its boxes while it loads, when it is full, partly empty or failed (${language})`, async ({
      page,
    }) => {
      const { cola, colaZero, appleJuice, blond, weizen, bitterballen } = bar.products;
      const answerWith = (products: (CheckoutProduct | null)[]) => ({
        json: {
          personal: true,
          spots: products.flatMap((product, spot) =>
            product ? [{ spot, containerId: bar.container.id, productId: product.id }] : [],
          ),
        },
      });
      let finishLoading!: () => void;
      const loading = new Promise<void>((resolve) => {
        finishLoading = resolve;
      });
      const full = answerWith([cola, colaZero, appleJuice, blond, weizen, bitterballen]);
      let answer: { status?: number; json: object } = full;
      await page.route('**/quick-buy?*', async (route) => {
        await loading;
        await route.fulfill(answer);
      });

      const checkout = new CheckoutDriver(page);
      await checkout.setLanguage(language);
      const expectDockBoxes = async (state: string) => {
        expectBox(await boxOf(checkout.dock(), `${state} dock`), DOCK_BOX, `${state} dock`);
        await expect(checkout.dockSpots()).toHaveCount(6);
        for (const [index, spot] of (await checkout.dockSpots().all()).entries()) {
          const expected = { ...DOCK_SPOT_BOX, x: DOCK_SPOT_BOX.x + DOCK_SPOT_STEP * index };
          expectBox(await boxOf(spot, `${state} spot ${index}`), expected, `${state} spot ${index}`);
        }
        const grid = await boxOf(page.getByTestId('product-grid'), 'grid');
        expect(grid.y + grid.height, `${state}: grid above dock`).toBeLessThan(DOCK_BOX.y);
      };

      await checkout.openAs(bar.pos.id, bar.buyers.mila);
      await expect(checkout.dock()).toHaveAttribute('aria-busy', 'true');
      await expectDockBoxes('loading');
      finishLoading();
      await expect(checkout.dock().getByRole('button')).toHaveCount(6);
      await expectDockBoxes('full');

      for (const [state, next, buttons] of [
        ['partly empty', answerWith([cola, null, blond]), 2],
        ['failed', { status: 500, json: {} }, 0],
      ] as const) {
        answer = next;
        await checkout.openAs(bar.pos.id, bar.buyers.mila);
        await expect(checkout.dock()).toHaveAttribute('aria-busy', 'false');
        await expect(checkout.dock().getByRole('button')).toHaveCount(buttons);
        await expectDockBoxes(state);
      }
    });

    for (const mode of ['self-service', 'staffed'] as const) {
      test(`checkout controls keep their boxes on a ${mode} till, empty and with an order (${language})`, async ({
        page,
      }) => {
        const till = mode === 'staffed' ? borrel : bar;
        const checkout = new CheckoutDriver(page);
        await checkout.setLanguage(language);
        await checkout.openAs(
          till.pos.id,
          mode === 'staffed' ? till.cashiers.alice : till.buyers.mila,
        );

        const expectFixedControls = async () => {
          expectBox(await boxOf(page.locator('main'), 'card'), CARD_BOX, 'card');
          expectBox(await boxOf(page.locator('aside'), 'rail'), RAIL_BOX, 'rail');

          const searchInput = page.getByRole('textbox', { name: words.searchLabel });
          await expect(searchInput).toBeVisible();
          expectBox(
            await boxOf(searchInput.locator('..'), 'search-box'),
            SEARCH_BOX,
            'search-box',
          );

          const categoryGroup = page.getByRole('group', { name: words.categories });
          const groupBox = await boxOf(categoryGroup, 'categories-group');
          expectClose(groupBox.x, 281, 'categories-group.x');
          expectClose(groupBox.y, 51, 'categories-group.y');
          expectClose(groupBox.height, 48, 'categories-group.height');
          expect(groupBox.x + groupBox.width, 'categories-group.right').toBeLessThanOrEqual(
            SETTINGS_BOX.x - 12,
          );

          const categories = categoryGroup.getByRole('button');
          await expect(categories).toHaveCount(4);
          await expect(categories.first()).toHaveText(words.all);
          let nextX = 286;
          for (const category of await categories.all()) {
            const box = await boxOf(category, 'category');
            expectBox(box, { x: nextX, y: 56, width: box.width, height: 40 }, 'category');
            nextX = box.x + box.width + 4;
          }

          expectBox(
            await boxOf(page.getByRole('button', { name: labels.settings }), 'settings'),
            SETTINGS_BOX,
            'settings',
          );

          const tiles = await checkout.tiles().all();
          expect(tiles).toHaveLength(7);
          for (const [index, tile] of tiles.entries()) {
            expectBox(
              await boxOf(tile, `tile-${index}`),
              {
                x: TILE_COLUMNS[index % 5]!,
                y: 115 + 218 * Math.floor(index / 5),
                width: 144,
                height: 204,
              },
              `tile-${index}`,
            );
          }

          const buyer = await boxOf(page.getByTestId('buyer'), 'buyer');
          expectClose(buyer.x + buyer.width, 1229, 'buyer.right');
          expectClose(buyer.y, 49, 'buyer.y');
          expectClose(buyer.height, 50, 'buyer.height');

          const totalEl = page.getByTestId('order-total');
          const total = await boxOf(totalEl, 'total');
          expectClose(total.x, 882, 'rail.left');
          expectClose(total.x + total.width, 1229, 'rail.right');
          expectClose(total.y + total.height, 895, 'total.bottom');

          const totalRow = totalEl.locator('> div').first();
          const totalLabelBox = await boxOf(
            totalRow.getByText(words.total, { exact: true }),
            'total-label',
          );
          const totalAmountBox = await boxOf(totalRow.locator('> *').last(), 'total-amount');
          expectClose(
            totalLabelBox.y + totalLabelBox.height / 2,
            totalAmountBox.y + totalAmountBox.height / 2,
            'total-vertically-centered',
          );

          if (mode === 'staffed') {
            expect(buyer.x, 'staffed-buyer.x').toBeGreaterThanOrEqual(942);
            const payByCard = page.getByRole('button', { name: labels.payByCard });
            await expect(payByCard).toBeVisible();
            expectBox(
              await boxOf(checkout.checkoutButton(), 'staffed-charge'),
              STAFFED_CHARGE_BOX,
              'staffed-charge',
            );
            expectBox(await boxOf(payByCard, 'pay-by-card'), CARD_PAYMENT_BOX, 'pay-by-card');
          } else {
            await expect(page.getByTestId('buyer')).toHaveText('Mila');
            const linkCardBox = await boxOf(
              page.getByRole('button', { name: labels.linkCard }),
              'link-card',
            );
            expectClose(linkCardBox.x, 882, 'link-card.x');
            expectClose(linkCardBox.y, 49, 'link-card.y');
            expectClose(linkCardBox.height, 50, 'link-card.height');
            expectClose(buyer.x, linkCardBox.x + linkCardBox.width + 10, 'self-buyer.x');

            expectBox(
              await boxOf(checkout.checkoutButton(), 'self-checkout'),
              SELF_CHECKOUT_BOX,
              'self-checkout',
            );
            expectBox(
              await boxOf(page.getByRole('button', { name: labels.signOut }), 'sign-out'),
              SIGN_OUT_BOX,
              'sign-out',
            );
          }
        };

        await expectFixedControls();
        await checkout.tile('Cola').click();
        await checkout.tile('Blond').click();
        await expect(checkout.lines()).toHaveCount(2);
        await expectFixedControls();
        for (const [index, line] of (await checkout.lines().all()).entries()) {
          const top = 122 + 68 * index;
          const middle = top + 34;
          const lineBox = await boxOf(line, `line-${index}`);
          expectBox(lineBox, { x: 882, y: top, width: 347, height: 68 }, `line-${index}`);
          const [minus, plus] = await line.getByRole('button').all();
          for (const [button, x] of [
            [minus!, 1059],
            [plus!, 1129],
          ] as const) {
            expectBox(
              await boxOf(button, 'step'),
              { x, y: middle - 17, width: 34, height: 34 },
              `step-${index}-${x}`,
            );
          }
        }
      });
    }
  }

  test('checkout expands fullscreen edge-to-edge on the 1333 x 800 tablet', async ({ page }) => {
    await page.setViewportSize({ width: 1333, height: 800 });
    const checkout = new CheckoutDriver(page);
    await checkout.openAs(borrel.pos.id, borrel.cashiers.alice);

    expectBox(
      await boxOf(page.locator('main'), 'tablet-card'),
      { x: 0, y: 0, width: 1333, height: 800 },
      'tablet-card',
    );
    expectBox(
      await boxOf(page.locator('aside'), 'tablet-rail'),
      { x: 941, y: 0, width: 392, height: 800 },
      'tablet-rail',
    );
    const firstTile = await boxOf(checkout.tiles().first(), 'tablet-tile-0');
    expectClose(firstTile.height, 184, 'tablet-tile-0.height');
  });
});

test.describe('pos/layout of the cashier picker', () => {
  test.describe.configure({ timeout: 90_000 });

  let till: ArrangedCheckoutResult;

  test.beforeAll(async () => {
    await scenario.reset();
    till = await scenario.arrangeCheckout();
  });

  const upTo = (count: number) => Array.from({ length: count }, (_, index) => index);
  const cases = [
    { title: '15 members on indexes 0 to 16 without 4 and 9', count: 17, left: [4, 9], language: 'en' },
    { title: 'slot 0 empty', count: 5, left: [0], language: 'nl' },
    { title: 'two members', count: 2, left: [], language: 'nl' },
    { title: '30 members', count: 30, left: [], language: 'en' },
  ] as const;

  for (const { title, count, left, language } of cases) {
    test(`every name keeps its place with ${title}`, async ({ page }) => {
      const { bob } = till.cashiers;
      await scenario.arrangeCheckoutMembers({ posId: till.pos.id, keep: bob.id, count, left: [...left] });
      const checkout = new CheckoutDriver(page);
      await checkout.setLanguage(language);
      await checkout.openAs(till.pos.id, bob);
      await checkout.order(till.products.cola, till.products.blond);
      await checkout.pickBuyer(till.buyers.elias);
      const line = await boxOf(checkout.lines().first(), 'line');
      await checkout.openCashierPicker();

      const isLeft = new Set<number>(left);
      const slots = upTo(count).filter((index) => !isLeft.has(index));
      const names = checkout.cashierPicker().getByTestId('cashier');
      await expect(names).toHaveCount(slots.length);

      const gridBox = await boxOf(
        checkout.cashierPicker().getByTestId('cashier-names').locator('> div').first(),
        'cashier-grid',
      );
      expectClose(gridBox.x, 55, 'cashier-grid.x');
      expectClose(gridBox.y, 115, 'cashier-grid.y');
      const tileWidth = (gridBox.width - 28) / 3;
      expectClose(tileWidth, 249, 'cashier-tile.width');

      for (const slot of slots) {
        const name = slot === count - 1 ? bob.name : `Member Number ${slot}`;
        expectBox(
          await boxOf(checkout.cashier(name), name),
          {
            x: gridBox.x + (tileWidth + 14) * (slot % 3),
            y: 115 + 90 * Math.floor(slot / 3),
            width: tileWidth,
            height: 76,
          },
          name,
        );
      }

      const back = checkout
        .cashierPicker()
        .getByRole('button', { name: language === 'en' ? 'Back' : 'Terug' });
      const backBox = await boxOf(back, 'back');
      expectClose(backBox.x, 55, 'back.x');
      expectClose(backBox.y, 51, 'back.y');
      expectClose(backBox.height, 48, 'back.height');
      expect(backBox.width, 'back.width').toBeGreaterThanOrEqual(44);

      expectBox(
        await boxOf(checkout.checkoutButton(), 'checkout'),
        STAFFED_CHECKOUT_BOX,
        'checkout',
      );
      expect(await boxOf(checkout.lines().first(), 'line')).toEqual(line);
      await checkout.saveProof(`layout-cashier-picker-${slots.length}`);

      const last = checkout.cashier(bob.name);
      await last.scrollIntoViewIfNeeded();
      await last.click();
      await expect(checkout.lines()).toHaveCount(0);
    });
  }
});
