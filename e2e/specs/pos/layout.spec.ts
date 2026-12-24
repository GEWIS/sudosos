import { expect, test, type Locator } from '@playwright/test';
import { CheckoutDriver } from '../../drivers/checkout-driver';
import { UnlockDriver, type Box } from '../../drivers/operator-unlock-driver';
import { scenario, type ArrangedCheckoutResult } from '../../fixtures/scenario';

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

async function expectCentered(locator: Locator, expectedCenter: { x: number; y: number }, label: string) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Missing bounding box for ${label}`);
  expectClose(box.x + box.width / 2, expectedCenter.x, `${label}.cx`);
  expectClose(box.y + box.height / 2, expectedCenter.y, `${label}.cy`);
  expect(box.width, `${label}.width`).toBeGreaterThanOrEqual(44);
  expect(box.height, `${label}.height`).toBeGreaterThanOrEqual(44);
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
        ? { signOut: 'Sign out', settings: 'Settings', linkCard: 'Link card' }
        : { signOut: 'Uitloggen', settings: 'Instellingen', linkCard: 'Kaart koppelen' };

    const words =
      language === 'en'
        ? { search: 'Search products', categories: 'Categories' }
        : { search: 'Producten zoeken', categories: 'Categorieën' };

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

      const signOutBox = await page.getByRole('button', { name: labels.signOut }).boundingBox();
      if (!signOutBox) throw new Error('Missing bounding box for sign out');
      expectBox(signOutBox, { x: 1169, y: 844, width: 64, height: 64 }, 'sign-out');

      await expectCentered(
        page.getByRole('button', { name: labels.settings }),
        { x: 44, y: 977 },
        'settings',
      );
      await expectCentered(
        page.getByRole('button', { name: labels.linkCard }),
        { x: 132, y: 977 },
        'link-card',
      );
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

      await expectCentered(
        page.getByRole('button', { name: labels.settings }),
        { x: 44, y: 977 },
        'staffed-settings',
      );
    });

    test(`the buyer picker and the order header keep their boxes (${language})`, async ({ page }) => {
      const checkout = new CheckoutDriver(page);
      await checkout.setLanguage(language);
      await checkout.openAs(borrel.pos.id, borrel.cashiers.alice);
      await checkout.tile('Cola').click();

      const { close, noOne, lock } =
        language === 'en'
          ? {
              close: 'Close',
              noOne: 'Select no one',
              lock: 'Keep this buyer after the sale',
            }
          : { close: 'Sluiten', noOne: 'Kies niemand', lock: 'Houd deze koper na de verkoop' };

      const expectHeader = async (label: string) => {
        const buyer = await boxOf(checkout.buyer(), label);
        expectClose(buyer.x + buyer.width, 1233, `${label}.right`);
        expectClose(buyer.y, 67, `${label}.y`);
        expectClose(buyer.height, 50, `${label}.height`);
        expect(buyer.x, `${label}.x`).toBeGreaterThanOrEqual(955);
        const line = await boxOf(checkout.lines().first(), 'line');
        expectClose(line.y + line.height / 2, 167, `${label}: line.cy`);
      };
      const expectLock = async (label: string) =>
        expectBox(
          await boxOf(page.getByRole('button', { name: lock }), label),
          { x: 883, y: 66, width: 60, height: 52 },
          label,
        );

      await expectHeader('no buyer');
      await checkout.openPicker();
      const picker = checkout.picker();
      const expectPickerControls = async () => {
        expectBox(
          await boxOf(picker.getByRole('button', { name: close }), 'close'),
          { x: 67, y: 75, width: 56, height: 48 },
          'close',
        );
        expectBox(
          await boxOf(picker.getByRole('textbox'), 'search'),
          { x: 139, y: 75, width: 195, height: 48 },
          'search',
        );
        expectBox(
          await boxOf(picker.getByRole('button', { name: noOne }), 'no-one'),
          { x: 350, y: 75, width: 145, height: 48 },
          'no-one',
        );
      };
      await expectPickerControls();
      await checkout.searchBuyer('zoe');
      await expect(checkout.buyerRows()).toHaveCount(4);
      await expectPickerControls();
      for (const [index, row] of (await checkout.buyerRows().all()).entries()) {
        expectBox(
          await boxOf(row, `row-${index}`),
          { x: 67, y: 143 + 64 * index, width: 786, height: 52 },
          `row-${index}`,
        );
      }
      await picker.getByRole('button', { name: close }).click();

      const { elias, robin, wilhelmina } = borrel.buyers;
      expect(wilhelmina.name).toHaveLength(40);
      for (const person of [elias, robin, wilhelmina]) {
        await checkout.pickBuyer(person);
        await expectHeader(person.name);
        await expectLock(`lock for ${person.name}`);
        expectBox(
          await boxOf(checkout.checkoutButton(), 'checkout'),
          { x: 883, y: 844, width: 262, height: 64 },
          'checkout',
        );
      }
      await page.getByRole('button', { name: lock }).click();
      await expect(page.getByRole('button', { name: lock })).toHaveAttribute('aria-pressed', 'true');
      await expectHeader('locked');
      await expectLock('locked');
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
          await expectCentered(
            page.getByRole('button', { name: words.search }),
            { x: 95, y: 99 },
            'search',
          );
          const categories = page.getByRole('group', { name: words.categories }).getByRole('button');
          await expect(categories).toHaveCount(3);
          let nextX = 139;
          for (const category of await categories.all()) {
            const box = await boxOf(category, 'category');
            expectBox(box, { x: nextX, y: 75, width: box.width, height: 48 }, 'category');
            nextX = box.x + box.width + 16;
          }
          const tiles = await checkout.tiles().all();
          expect(tiles).toHaveLength(7);
          for (const [index, tile] of tiles.entries()) {
            expectBox(
              await boxOf(tile, `tile-${index}`),
              {
                x: [80, 234, 388, 543, 697][index % 5]!,
                y: 151 + 216 * Math.floor(index / 5),
                width: 145,
                height: 200,
              },
              `tile-${index}`,
            );
          }
          const buyer = await boxOf(page.getByTestId('buyer'), 'buyer');
          expectClose(buyer.x + buyer.width, 1233, 'buyer.right');
          expectClose(buyer.y, 67, 'buyer.y');
          expectClose(buyer.height, 50, 'buyer.height');
          expect(buyer.x).toBeGreaterThanOrEqual(955);
          const total = await boxOf(page.getByTestId('order-total'), 'total');
          expectClose(total.x, 883, 'rail.left');
          expectClose(total.x + total.width, 1233, 'rail.right');
          expectClose(total.y + total.height, 832, 'total.bottom');
          await expectCentered(
            page.getByRole('button', { name: labels.settings }),
            { x: 44, y: 977 },
            'settings',
          );
          if (mode === 'staffed') {
            expectBox(
              await boxOf(checkout.checkoutButton(), 'checkout'),
              { x: 883, y: 844, width: 262, height: 64 },
              'checkout',
            );
          } else {
            expectBox(
              await boxOf(page.getByRole('button', { name: labels.signOut }), 'sign-out'),
              { x: 1169, y: 844, width: 64, height: 64 },
              'sign-out',
            );
            await expectCentered(
              page.getByRole('button', { name: labels.linkCard }),
              { x: 132, y: 977 },
              'link-card',
            );
          }
        };

        await expectFixedControls();
        await checkout.tile('Cola').click();
        await checkout.tile('Blond').click();
        await expect(checkout.lines()).toHaveCount(2);
        await expectFixedControls();
        for (const [index, line] of (await checkout.lines().all()).entries()) {
          const middle = 167 + 68 * index;
          const lineBox = await boxOf(line, 'line');
          expectClose(lineBox.y + lineBox.height / 2, middle, `line-${index}.cy`);
          const [minus, plus] = await line.getByRole('button').all();
          for (const [button, x] of [
            [minus!, 1055],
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
      for (const slot of slots) {
        const name = slot === count - 1 ? bob.name : `Member Number ${slot}`;
        expectBox(
          await boxOf(checkout.cashier(name), name),
          {
            x: 67 + 273.5 * (slot % 3),
            y: 147 + 96 * Math.floor(slot / 3),
            width: 257,
            height: 80,
          },
          name,
        );
      }
      const close = checkout
        .cashierPicker()
        .getByRole('button', { name: language === 'en' ? 'Close' : 'Sluiten' });
      expectBox(await boxOf(close, 'close'), { x: 67, y: 75, width: 56, height: 48 }, 'close');
      expectBox(
        await boxOf(checkout.checkoutButton(), 'checkout'),
        { x: 883, y: 844, width: 262, height: 64 },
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
