import { expect, test, type Locator } from '@playwright/test';
import { UnlockDriver, type Box } from '../../drivers/operator-unlock-driver';
import { scenario } from '../../fixtures/scenario';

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
  }
});
